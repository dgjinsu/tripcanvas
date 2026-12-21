import { inviteKey, removeToken } from "../auth/tokenStorage";
import { pendingCopyKey } from "../tripCopy/pendingCopy";
import { commentsSeenKey } from "../tripMap/commentsSeen";
import { newsSeenKey } from "../tripMap/newsSeen";
import { visitedKey } from "../tripMap/todayVisited";
import { forgetTripOnDevice } from "./forgetTrip";

/**
 * 이 기기에서 그 여행을 모두 지운다. 여행을 지웠거나, 여행에서 나갔거나, 탈퇴했을 때 쓴다(결정 0036, 0085, 0089).
 * 토큰, 초대 코드, 저장본, IndexedDB, 다녀왔어요·읽은 댓글·본 소식, 넣기 전 복사본이다.
 * 이 기기에 여행의 값을 새로 두면 여기에도 더한다.
 */
export function forgetJoinedTrip(tripId: string): void {
  removeToken(localStorage, tripId);
  localStorage.removeItem(inviteKey(tripId));
  localStorage.removeItem(visitedKey(tripId));
  localStorage.removeItem(commentsSeenKey(tripId));
  localStorage.removeItem(newsSeenKey(tripId));
  localStorage.removeItem(pendingCopyKey(tripId));
  void forgetTripOnDevice(tripId);
}

/**
 * 로그아웃할 때 내가 만든 여행의 토큰과 저장본을 지운다(결정 0077).
 * 같은 기기를 다른 사람이 써도 내 여행에 들어가지 못한다. 다시 로그인하면 세션으로 토큰을 받는다.
 */
export function forgetOwnTripsOnLogout(tripIds: readonly string[]): void {
  for (const tripId of tripIds) {
    removeToken(localStorage, tripId);
    void forgetTripOnDevice(tripId);
  }
}
