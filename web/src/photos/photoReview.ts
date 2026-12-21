// 사진으로 후보 넣기의 확인 단계(결정 0076). React 없이 쓰고 화면은 useSyncExternalStore로 구독한다.
//
// 1. 고른 사진의 앞부분만 브라우저에서 읽어 위치와 찍은 시각을 꺼낸다. 사진은 어디에도 보내거나 저장하지 않는다.
// 2. 100m 안에서 찍은 사진은 한 자리로 묶는다. 위치가 없거나 한국 밖이거나 읽지 못한 사진은 수만 알린다.
// 3. 사람이 고른 자리만 직접 핀 후보로 넣는다. 핀에는 위치, 이름, 카테고리만 남는다.
//
// 파일, 위치, 찍은 시각은 이 객체의 메모리에만 있다. 넣지 않은 자리는 문서와 브라우저 저장소에 쓰지 않는다.
import type { CandidateResult } from "../collab/candidates";
import { PIN_TEXT_MAX, type Category, type NewPin } from "../collab/pins";
import type { LatLng } from "../geo/latLng";
import type { PhotoMeta } from "./photoExif";
import {
  PHOTO_PICK_MAX,
  photoSpotName,
  photoSpotPin,
  sortPhotos,
  type PhotoSort,
} from "./photoSpots";

export interface PhotoRow {
  key: string;
  position: LatLng;
  /** 묶인 사진 수 */
  count: number;
  takenAt: string | null;
  /** 핀 이름 칸의 글. 처음에는 찍은 날이다 */
  name: string;
  category: Category;
  include: boolean;
  /** 넣은 뒤의 결과. 있으면 다시 넣지 않는다 */
  result: CandidateResult | null;
}

export type PhotoPhase = "idle" | "reading" | "review";

export interface PhotoState {
  phase: PhotoPhase;
  rows: readonly PhotoRow[];
  /** 고른 사진 수. 넘쳐서 뺀 것은 넣지 않는다 */
  picked: number;
  /** 한 번에 읽는 수를 넘어 뺀 사진 수 */
  dropped: number;
  skipped: Omit<PhotoSort, "spots">;
}

export const INITIAL_PHOTO_STATE: PhotoState = {
  phase: "idle",
  rows: [],
  picked: 0,
  dropped: 0,
  skipped: { noLocation: 0, abroad: 0, heifUnread: 0, unknown: 0 },
};

export interface PhotoReview {
  getState: () => PhotoState;
  subscribe: (listener: () => void) => () => void;
  /**
   * 사진들을 읽는다. 앞의 결과는 버린다. 읽기가 끝나면 풀린다.
   * 그사이 다시 고르거나 처음으로 돌아가 이 결과를 버렸으면 false다.
   * `picked`는 고른 사진 수다. 공유로 받을 때는 서비스 워커가 먼저 덜어 내서 `files`보다 많을 수 있다
   */
  pick(
    files: readonly Blob[],
    category?: Category,
    picked?: number,
  ): Promise<boolean>;
  /** 사진 고르기 전으로 돌아간다. 읽는 중인 결과는 버린다 */
  reset(): void;
  setInclude(key: string, include: boolean): void;
  setName(key: string, name: string): void;
  setCategory(key: string, category: Category): void;
  /** 넣은 결과를 줄에 적는다. `keys`와 `results`는 같은 순서다 */
  markAdded(keys: readonly string[], results: readonly CandidateResult[]): void;
}

export interface PhotoReviewDeps {
  read(file: Blob): Promise<PhotoMeta>;
  /** 한국 밖에서 찍은 사진도 넣는다. 해외 여행이다(결정 0088) */
  anywhere?: boolean;
}

/** 넣을 수 있는 줄: 체크했고 아직 넣지 않았다 */
export function isPhotoRowReady(row: PhotoRow): boolean {
  return row.include && row.result === null;
}

/** 더 할 일이 없는 결과인지. 패널을 다시 열 때 이 결과 대신 고르기부터 보여 준다 */
export function isPhotoDone(state: PhotoState): boolean {
  return (
    state.phase === "review" && state.rows.every((row) => row.result !== null)
  );
}

export function photoRowToPin(row: PhotoRow): NewPin {
  return photoSpotPin(row.position, row.name, row.category);
}

export function createPhotoReview(deps: PhotoReviewDeps): PhotoReview {
  let state = INITIAL_PHOTO_STATE;
  const listeners = new Set<() => void>();
  /** 고르기 한 번마다 늘린다. 다른 번호의 결과는 버린다 */
  let generation = 0;

  function emit(next: PhotoState): void {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  }

  function updateRow(key: string, change: (row: PhotoRow) => PhotoRow): void {
    const rows = state.rows.map((row) => (row.key === key ? change(row) : row));
    emit({ ...state, rows });
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async pick(files, category = "other", picked = files.length) {
      const mine = ++generation;
      const taken = files.slice(0, PHOTO_PICK_MAX);
      const total = Math.max(picked, files.length);
      emit({
        ...INITIAL_PHOTO_STATE,
        phase: "reading",
        picked: total,
        dropped: total - taken.length,
      });
      // 파일마다 앞부분만 읽는다. 하나가 실패해도 나머지는 읽는다(read가 던지지 않게 한다).
      const metas = await Promise.all(
        taken.map((file) =>
          deps.read(file).catch((): PhotoMeta => ({ type: "unknown" })),
        ),
      );
      if (mine !== generation) {
        return false;
      }
      const { spots, ...skipped } = sortPhotos(metas, {
        anywhere: deps.anywhere ?? false,
      });
      emit({
        ...state,
        phase: "review",
        skipped,
        rows: spots.map((spot) => ({
          key: spot.key,
          position: spot.position,
          count: spot.count,
          takenAt: spot.takenAt,
          name: photoSpotName(spot.takenAt),
          category,
          include: true,
          result: null,
        })),
      });
      return true;
    },
    reset() {
      generation++;
      emit(INITIAL_PHOTO_STATE);
    },
    setInclude(key, include) {
      updateRow(key, (row) => ({ ...row, include }));
    },
    setName(key, name) {
      updateRow(key, (row) => ({ ...row, name: name.slice(0, PIN_TEXT_MAX) }));
    },
    setCategory(key, category) {
      updateRow(key, (row) => ({ ...row, category }));
    },
    markAdded(keys, results) {
      const byKey = new Map(keys.map((key, i) => [key, results[i]]));
      emit({
        ...state,
        rows: state.rows.map((row) => {
          const result = byKey.get(row.key);
          return result ? { ...row, result } : row;
        }),
      });
    },
  };
}

/**
 * 사진이 어디서 왔는가. 할 일을 알리는 글이 다르다(결정 0091).
 * - `pick`: 붙여넣기 패널에서 사람이 골랐다(결정 0076).
 * - `share`: 휴대폰 갤러리의 공유하기로 받았다(결정 0083). 사람이 고른 적이 없다.
 */
export type PhotoSource = "pick" | "share";

/** 넣지 못한 사진을 알리는 글. 없으면 빈 목록이다 */
export function photoNotes(
  state: PhotoState,
  source: PhotoSource = "pick",
): string[] {
  const { noLocation, abroad, heifUnread, unknown } = state.skipped;
  const notes: string[] = [];
  if (state.dropped > 0) {
    notes.push(
      `한 번에 ${PHOTO_PICK_MAX}장까지 읽어요. 뒤의 ${state.dropped}장은 읽지 않았어요.`,
    );
  }
  if (noLocation > 0) {
    notes.push(`위치가 없는 사진 ${noLocation}장은 넣지 않았어요.`);
  }
  if (abroad > 0) {
    notes.push(
      `한국 밖에서 찍은 사진 ${abroad}장은 넣지 않았어요. 지도가 국내만 보여 줘요.`,
    );
  }
  if (heifUnread > 0) {
    // 공유받은 사진은 고른 적이 없다. 바꿔 고르라고 하지 않고 그 장소를 넣을 길을 알린다.
    notes.push(
      source === "share"
        ? `HEIC 사진 ${heifUnread}장은 위치를 읽지 못했어요. 그 장소는 여행 화면에서 검색해 넣어 주세요.`
        : `HEIC 사진 ${heifUnread}장은 위치를 읽지 못했어요. JPEG로 바꿔 골라 주세요.`,
    );
  }
  if (unknown > 0) {
    notes.push(`위치를 읽을 수 없는 파일 ${unknown}장은 넣지 않았어요.`);
  }
  return notes;
}
