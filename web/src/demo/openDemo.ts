import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import type { Trip } from "../api/endpoints";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import type { TripServices } from "../tripMap/tripServices";
import { startDemoFriend } from "./demoFriend";
import { createDemoServices } from "./demoServices";
import { newsSeenKey } from "../tripMap/newsSeen";
import { DEMO_FRIEND, demoTrip, ME, seedDemo } from "./demoTrip";

/**
 * 서버에 잇지 않으므로 처음부터 끝까지 이 상태다. 이 기기에도 저장하지 않는다.
 * 화면은 `synced`를 보고 문서를 믿고 그린다.
 */
export const DEMO_STATE: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: false,
};

export interface Demo {
  trip: Trip;
  connection: TripConnection;
  services: TripServices;
}

/** 견본 여행을 브라우저 메모리에 연다(결정 0068). `connection.destroy()`로 버린다 */
export function openDemo({
  now,
  still,
}: {
  now: number;
  still: boolean;
}): Demo {
  const doc = new Y.Doc();
  const { lodgings, seenUntil } = seedDemo(doc, now);
  const trip = demoTrip(now);
  // 친구의 것을 먼저 만든다. 까닭은 startDemoFriend에 있다.
  const friendAwareness = new Awareness(new Y.Doc());
  const awareness = new Awareness(doc);
  const friendLeaves = startDemoFriend(
    friendAwareness,
    awareness,
    DEMO_FRIEND,
    lodgings,
    { still },
  );
  return {
    trip,
    // 처음 여는 사람처럼 모두 지난 소식이면 부른 댓글을 볼 수 없다. 부른 댓글만 새 소식으로 남긴다(결정 0075).
    services: createDemoServices({
      [newsSeenKey(trip.id)]: JSON.stringify({
        me: ME,
        until: seenUntil,
        keys: [],
      }),
    }),
    connection: {
      doc,
      awareness,
      getState: () => DEMO_STATE,
      subscribe: () => () => undefined,
      reconnect: () => undefined,
      destroy: () => {
        friendLeaves();
        friendAwareness.doc.destroy();
        awareness.destroy();
        doc.destroy();
      },
    },
  };
}
