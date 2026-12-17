// 견본 여행에 함께 있는 가짜 친구(결정 0068). 접속 상태만 바꾸고 문서에는 쓰지 않는다.
// 진짜 접속과 같은 길을 지나게 다른 기기의 Awareness를 하나 두고 내 것에 이어 붙인다.
import {
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  type Awareness,
} from "y-protocols/awareness";
import type { LatLng } from "../geo/latLng";
import {
  setPresenceFields,
  type AwarenessChanges,
  type PresenceParticipant,
} from "../presence/awareness";

/** 한 곳에 머무는 시간과 다음 곳으로 가는 시간(ms) */
export const FRIEND_REST_MS = 4000;
export const FRIEND_MOVE_MS = 1500;
/** 커서를 보내는 간격. 진짜 커서와 같이 초당 20번이다 */
const FRAME_MS = 50;
/** 커서가 핀을 덮지 않게 비켜 두는 만큼(도) */
const BESIDE = { lat: -0.0012, lng: 0.0022 };
/** 따라가는 사람에게 보여 줄 확대 단계 */
const VIEW_LEVEL = 6;

const beside = ({ lat, lng }: LatLng): LatLng => ({
  lat: lat + BESIDE.lat,
  lng: lng + BESIDE.lng,
});
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * 친구가 들어와 커서로 `stops`를 차례로 한 번 둘러보고 커서를 거둔다. 접속은 남아 아바타와 따라가기는 그대로다.
 * 끝없이 움직이면 눈에 거슬려서 한 번만 돈다. 커서를 두면 시트와 패널의 글을 가린다.
 * `still`이면(움직임 줄이기) 움직이지 않고 마지막 곳에 잠깐 있다가 거둔다.
 * 돌려주는 함수를 부르면 나간다.
 *
 * `friend`는 `target`보다 먼저 만든 것이어야 한다. Awareness는 저마다 타이머로 30초 동안 소식이 없는 기기를 지운다.
 * 탭을 오래 숨겼다 열면 먼저 만든 쪽의 타이머가 먼저 돈다. 친구가 먼저 소식을 보내야 지워지지 않는다.
 */
export function startDemoFriend(
  friend: Awareness,
  target: Awareness,
  participant: PresenceParticipant,
  stops: readonly { pinId: string; position: LatLng }[],
  { still, now = Date.now }: { still: boolean; now?: () => number },
): () => void {
  friend.on("update", ({ added, updated, removed }: AwarenessChanges) =>
    applyAwarenessUpdate(
      target,
      encodeAwarenessUpdate(friend, [...added, ...updated, ...removed]),
      friend,
    ),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;

  const arrive = (index: number) => {
    const stop = stops[index];
    if (!stop) {
      return;
    }
    const from = beside(stop.position);
    setPresenceFields(friend, {
      cursor: { ...from, t: now() },
      selection: stop.pinId,
      view: { kind: "pin", pinId: stop.pinId, level: VIEW_LEVEL },
    });
    const next = stops[index + 1];
    if (!next) {
      timer = setTimeout(
        () => setPresenceFields(friend, { cursor: null, selection: null }),
        FRIEND_REST_MS,
      );
      return;
    }
    const to = beside(next.position);
    const move = (elapsed: number) => {
      if (elapsed >= FRIEND_MOVE_MS) {
        arrive(index + 1);
        return;
      }
      const t = ease(elapsed / FRIEND_MOVE_MS);
      setPresenceFields(friend, {
        cursor: {
          lat: from.lat + (to.lat - from.lat) * t,
          lng: from.lng + (to.lng - from.lng) * t,
          t: now(),
        },
        selection: null,
      });
      timer = setTimeout(() => move(elapsed + FRAME_MS), FRAME_MS);
    };
    timer = setTimeout(() => move(FRAME_MS), FRIEND_REST_MS);
  };

  const { id, nickname, color } = participant;
  setPresenceFields(friend, { participant: { id, nickname, color } });
  arrive(still ? stops.length - 1 : 0);

  return () => {
    clearTimeout(timer);
    // destroy()가 상태를 비우고 알려서 내 쪽에서도 사라진다.
    friend.destroy();
  };
}
