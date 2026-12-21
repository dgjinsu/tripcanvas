// 지운 장소 패널의 글(결정 0078). React를 가져오지 않는다.
import type { DeletedPin, RestoreResult } from "../collab/deletedPins";
import { withObject } from "../text/korean";

/** 목록과 알림에 쓸 이름. 사람이 쓴 이름, 검색어 순서다. 카카오에서 찾은 이름은 쓰지 않는다(결정 0007) */
export function deletedLabel(pin: DeletedPin): string {
  if (pin.slot) {
    return `‘${pin.name ?? "이름 없는 자리"}’ 자리`;
  }
  return pin.name ?? pin.query ?? "이름 없는 장소";
}

/** "방금", "5분 전", "3시간 전", "2일 전". 앞선 시각은 방금이다 */
export function agoText(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) {
    return "방금";
  }
  if (minutes < 60) {
    return `${minutes}분 전`;
  }
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}시간 전` : `${Math.floor(hours / 24)}일 전`;
}

/** 되살리면 함께 돌아오는 것. 없으면 빈 배열이다 */
export function deletedFacts(pin: DeletedPin): string[] {
  const facts: string[] = [];
  if (pin.day !== null) {
    facts.push(`Day ${pin.day} 동선`);
  } else if (pin.confirmed && !pin.slot) {
    facts.push("확정");
  }
  if (pin.nights.length > 0) {
    facts.push(`${pin.nights.join("·")}박째 숙소`);
  }
  if (pin.votes > 0) {
    facts.push(`표 ${pin.votes}`);
  }
  if (pin.comments > 0) {
    facts.push(`댓글 ${pin.comments}`);
  }
  return facts;
}

/** 되살리기를 누른 뒤의 안내. 첫 글은 늘 있고, 둘째 글은 돌아오지 못한 것이 있을 때만 있다 */
export function restoreMessage(
  label: string,
  result: RestoreResult,
): { text: string; note: string | null; restored: boolean } {
  switch (result.status) {
    case "live":
      return {
        text: `${withObject(label)} 이미 다른 사람이 되살렸어요.`,
        note: null,
        restored: true,
      };
    case "gone":
      return {
        text: `${withObject(label)} 되살리지 못했어요. 다른 사람이 먼저 되살렸다가 다시 지웠을 수 있어요.`,
        note: null,
        restored: false,
      };
    case "restored": {
      const notes: string[] = [];
      if (result.outsideDay !== null) {
        notes.push(
          `Day ${result.outsideDay}는 지금 여행 기간 밖이라 날짜를 정하지 않은 확정 장소로 돌아왔어요.`,
        );
      }
      if (result.takenNights.length > 0) {
        notes.push(
          `${result.takenNights.join("·")}박째는 다른 숙소로 정해져 있어 그대로 뒀어요.`,
        );
      }
      if (result.takenSlots.length > 0) {
        notes.push(
          `정해 두었던 자리 ${result.takenSlots.length}곳은 그사이 다른 장소로 정해져 그대로 뒀어요.`,
        );
      }
      return {
        text: `${withObject(label)} 되살렸어요.`,
        note: notes.length > 0 ? notes.join(" ") : null,
        restored: true,
      };
    }
  }
}
