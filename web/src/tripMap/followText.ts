// 따라가기 안내 글.
import type { FollowState } from "../presence/followSession";
import { withSubject } from "../text/korean";

/** `민지가 내 화면을 보고 있어요`. 둘까지 이름을 적는다. 아무도 없으면 null이다 */
export function followersText(followers: FollowState["followers"]) {
  const [first, second] = followers;
  if (!first) {
    return null;
  }
  const who =
    followers.length > 2
      ? `${first.nickname} 외 ${followers.length - 1}명이`
      : withSubject(
          second ? `${first.nickname}, ${second.nickname}` : first.nickname,
        );
  return `${who} 내 화면을 보고 있어요`;
}

/** 저절로 멈춘 까닭 */
export function stoppedText(stopped: FollowState["stopped"]) {
  if (stopped === null) {
    return null;
  }
  return stopped.reason === "gone"
    ? `${stopped.nickname} 화면과 연결이 끊겨 따라가기를 멈췄어요.`
    : `서로 따라가게 되어 ${stopped.nickname} 화면 따라가기를 멈췄어요.`;
}
