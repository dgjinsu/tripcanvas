import type * as Y from "yjs";
import type { CreatedTrip, NewTrip, Trip } from "../api/endpoints";
import { decodeParticipantToken } from "../auth/participantToken";
import { saveToken, type KeyValueStorage } from "../auth/tokenStorage";
import {
  buildTripCopy,
  summarizeTripCopy,
  type TripCopySummary,
} from "../collab/tripCopy";
import { tripCountry } from "../trip/countries";
import { dayCount } from "../trip/days";
import { chosenZone, TITLE_MAX, type TripFormValues } from "../trip/tripForm";
import { savePendingCopy } from "./pendingCopy";

// 내 여행을 복사해 새 여행을 만든다(결정 0079).
// 1. 지금 여행을 API에서 다시 받는다. 그사이 남이 기간을 바꿨으면 그 기간으로 Day를 나눈다(결정 0033).
// 2. API로 새 여행을 만든다. 제목, 기간, 지역은 API 서버에 있다.
// 3. 지금 여행 문서로 복사본 바이트를 한 번 짓는다. 새 여행의 내 참여자 id가 만든 사람이 된다.
// 4. 바이트를 이 기기에 두고 새 여행으로 간다. 여행 화면이 문서를 열 때 넣는다(`pendingCopy.ts`).

export interface CopyTripDeps {
  /** 복사할 여행을 API에서 다시 받는다. 문서의 Day를 나눌 기간이다 */
  loadSourceTrip: () => Promise<Trip>;
  createTrip: (trip: NewTrip) => Promise<CreatedTrip>;
  storage: KeyValueStorage;
  now?: () => number;
  newId?: () => string;
}

const SUFFIX = " 복사본";

/** 새 여행 제목의 처음 값. 길면 앞을 잘라 제목 길이 안에 넣는다 */
export function copyTitle(title: string): string {
  const base = title.trim();
  const room = TITLE_MAX - SUFFIX.length;
  return (base.length > room ? base.slice(0, room).trimEnd() : base) + SUFFIX;
}

/** 다이얼로그의 처음 값. 기간, 나라, 지역은 지금 여행 그대로다 */
export function copyFormValues(trip: Trip): TripFormValues {
  return {
    title: copyTitle(trip.title),
    startDate: trip.startDate,
    endDate: trip.endDate,
    region: trip.region,
    country: tripCountry(trip),
    timeZone: chosenZone(trip),
  };
}

/** 새 여행을 만들고 복사본을 이 기기에 둔다. 만든 여행을 돌려준다. 그 여행으로 가는 것은 부르는 쪽이 한다 */
export async function copyTrip(
  source: Y.Doc,
  values: TripFormValues,
  deps: CopyTripDeps,
): Promise<CreatedTrip> {
  const sourceTrip = await deps.loadSourceTrip();
  const sourceDays = dayCount(sourceTrip.startDate, sourceTrip.endDate);
  const days = dayCount(values.startDate, values.endDate);
  if (sourceDays < 1 || days < 1) {
    throw new RangeError("기간이 틀렸다");
  }
  const created = await deps.createTrip(values);
  const claims = decodeParticipantToken(created.participantToken);
  if (claims === null) {
    throw new Error("API가 준 참여자 토큰을 읽지 못했다");
  }
  saveToken(deps.storage, created.trip.id, created.participantToken);
  const update = buildTripCopy(source, {
    sourceDays,
    dayCount: days,
    participantId: claims.participantId,
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.newId ? { newId: deps.newId } : {}),
  });
  savePendingCopy(deps.storage, created.trip.id, update);
  return created;
}

/** 다이얼로그에 적는 안내. 무엇을 옮기고 무엇이 빠지는지 */
export function copyNotes(
  source: Y.Doc,
  sourceTrip: Trip,
  values: TripFormValues,
): { lines: string[]; warnings: string[] } {
  const sourceDays = dayCount(sourceTrip.startDate, sourceTrip.endDate);
  const days = dayCount(values.startDate, values.endDate);
  const lines: string[] = [];
  const warnings: string[] = [];
  if (sourceDays < 1) {
    return { lines, warnings };
  }
  const summary = summarizeTripCopy(source, sourceDays, Math.max(days, 1));
  lines.push(
    `장소 ${summary.pins}곳, 준비물 ${summary.packing}개를 Day별 동선, 숙소 확정, 시각과 함께 옮겨요.`,
    "표, 댓글, 가계부, 준비물 체크, 핀 페이지, 참여자와 초대 링크는 옮기지 않아요.",
  );
  if (summary.templates > 0) {
    lines.push(`저장한 틀 ${summary.templates}개도 옮겨요.`);
  }
  if (days < 1) {
    return { lines, warnings };
  }
  warnings.push(...copyWarnings(summary));
  return { lines, warnings };
}

/** 새 기간이 짧아 빠지는 것. 견본 가져오기도 쓴다(결정 0102) */
export function copyWarnings(summary: TripCopySummary): string[] {
  const warnings: string[] = [];
  if (summary.overflowDays.length > 0) {
    const list = summary.overflowDays.map((d) => `Day ${d}`).join(", ");
    warnings.push(
      `새 기간이 짧아서 ${list}의 장소 ${summary.overflowStops}곳은 Day를 정하지 않은 확정 장소로 들어가요.`,
    );
  }
  if (summary.overflowNights.length > 0) {
    const list = summary.overflowNights.map((n) => `${n}박째`).join(", ");
    warnings.push(`${list} 숙소 확정은 옮기지 않아요.`);
  }
  return warnings;
}
