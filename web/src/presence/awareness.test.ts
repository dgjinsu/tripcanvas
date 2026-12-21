import { afterEach, describe, expect, it, vi } from "vitest";
import type { Awareness } from "y-protocols/awareness";
import {
  createAwarenessGroup,
  destroyAwareness,
  leave,
} from "../test/awarenessPair";
import {
  announceTripRevision,
  groupPeople,
  hasNewTripRevision,
  remoteTripRevisions,
  listDevices,
  otherDevices,
  parseCursor,
  parseDrag,
  parseParticipant,
  parsePresence,
  parseSelection,
  parseFollowing,
  parseView,
  remoteCursors,
  remoteDrags,
  remoteSelections,
  setPresenceField,
  setPresenceFields,
  type AwarenessLike,
  type PresenceParticipant,
} from "./awareness";

const minji: PresenceParticipant = {
  id: "p-minji",
  nickname: "민지",
  color: "#DB2777",
};
const junho: PresenceParticipant = {
  id: "p-junho",
  nickname: "준호",
  color: "#047857",
};
const me: PresenceParticipant = {
  id: "p-me",
  nickname: "나",
  color: "#2563EB",
};

describe("접속 상태 읽기", () => {
  it("참여자는 id, 닉네임, #RRGGBB 색을 받는다", () => {
    expect(parseParticipant({ ...minji, extra: 1 })).toEqual(minji);
    expect(parseParticipant({ ...minji, id: "" })).toBeNull();
    expect(parseParticipant({ ...minji, nickname: 3 })).toBeNull();
    expect(parseParticipant({ ...minji, color: "red" })).toBeNull();
    // CSS로 바깥 주소를 부르는 값을 막는다.
    expect(
      parseParticipant({ ...minji, color: "url(https://x.example/a)" }),
    ).toBeNull();
    expect(
      parseParticipant({ ...minji, nickname: "가".repeat(5000) })?.nickname,
    ).toBe("가".repeat(30));
    expect(parseParticipant(null)).toBeNull();
    expect(parseParticipant([minji])).toBeNull();
  });

  it("커서는 범위 안의 위도·경도와 보낸 시각이다. null이면 없다", () => {
    expect(parseCursor({ lat: 37.5, lng: 127, t: 1000, x: 9 })).toEqual({
      lat: 37.5,
      lng: 127,
      t: 1000,
    });
    expect(parseCursor(null)).toBeNull();
    expect(parseCursor({ lat: 37.5, lng: 127 })).toBeNull();
    expect(parseCursor({ lat: 91, lng: 127, t: 1 })).toBeNull();
    expect(parseCursor({ lat: 37, lng: -181, t: 1 })).toBeNull();
    expect(parseCursor({ lat: Number.NaN, lng: 127, t: 1 })).toBeNull();
    expect(parseCursor({ lat: "37", lng: 127, t: 1 })).toBeNull();
    expect(parseCursor({ lat: 37, lng: 127, t: Infinity })).toBeNull();
    // 화면 픽셀로 보낸 커서는 받지 않는다.
    expect(parseCursor({ x: 100, y: 200, t: 1 })).toBeNull();
  });

  it("보는 지도는 가운데, 핀, 모두 맞추기 셋 중 하나다", () => {
    const free = { kind: "free", lat: 37.5, lng: 127, level: 5 };
    const pin = { kind: "pin", pinId: "pin-1", level: 4 };
    // 모르는 필드는 버린다. 이어서 따라가는 사람에게 다시 나가기 때문이다.
    expect(parseView({ ...free, extra: 1 })).toEqual(free);
    expect(parseView({ ...pin, lat: 37.5, lng: 127 })).toEqual(pin);
    expect(parseView({ kind: "fit", lat: 37.5 })).toEqual({ kind: "fit" });

    expect(parseView(null)).toBeNull();
    expect(parseView({ kind: "box" })).toBeNull();
    expect(parseView({ ...free, lat: 91 })).toBeNull();
    expect(parseView({ ...pin, pinId: "" })).toBeNull();
    for (const level of [0, 15, 3.5, "5", Number.NaN, undefined]) {
      expect(parseView({ ...free, level })).toBeNull();
      expect(parseView({ ...pin, level })).toBeNull();
    }
  });

  it("따라가는 기기는 clientId 숫자다", () => {
    expect(parseFollowing(0)).toBe(0);
    expect(parseFollowing(4294967295)).toBe(4294967295);
    for (const value of [null, undefined, "3", -1, 1.5, Number.NaN]) {
      expect(parseFollowing(value)).toBeNull();
    }
  });

  it("선택은 핀 id 또는 null이다", () => {
    expect(parseSelection("pin-1")).toBe("pin-1");
    expect(parseSelection("")).toBeNull();
    expect(parseSelection(3)).toBeNull();
    expect(parseSelection(null)).toBeNull();
  });

  it("끌기는 핀 id와 위도·경도다", () => {
    expect(parseDrag({ pinId: "pin-1", lat: 37, lng: 127 })).toEqual({
      pinId: "pin-1",
      lat: 37,
      lng: 127,
    });
    expect(parseDrag({ pinId: "", lat: 37, lng: 127 })).toBeNull();
    expect(parseDrag({ pinId: "pin-1", lat: 37 })).toBeNull();
    expect(parseDrag(null)).toBeNull();
  });

  it("모양이 틀린 필드만 없는 것으로 보고 나머지는 읽는다", () => {
    expect(
      parsePresence({
        participant: minji,
        cursor: { lat: "x" },
        view: { kind: "fit" },
        following: "7",
        selection: 7,
        drag: { pinId: "pin-1", lat: 37, lng: 127 },
        chat: "여기 어때?",
      }),
    ).toEqual({
      participant: minji,
      cursor: null,
      view: { kind: "fit" },
      following: null,
      selection: null,
      drag: { pinId: "pin-1", lat: 37, lng: 127 },
      chat: "여기 어때?",
    });
    expect(parsePresence(undefined)).toEqual({
      participant: null,
      cursor: null,
      view: null,
      following: null,
      selection: null,
      drag: null,
      chat: null,
    });
    expect(parsePresence({ chat: { text: "x" } }).chat).toBeNull();
  });
});

describe("기기와 사람", () => {
  const states = new Map<number, unknown>([
    [30, { participant: minji, cursor: { lat: 37.5, lng: 127, t: 5 } }],
    [10, { participant: me }],
    [20, { participant: minji, selection: "pin-1" }],
    [40, { cursor: { lat: 37, lng: 127, t: 1 } }],
    [50, { participant: junho, drag: { pinId: "pin-2", lat: 35, lng: 129 } }],
  ]);

  it("기기는 clientId 순이고, 내 기기만 뺀다. 같은 참여자의 다른 기기는 남긴다", () => {
    expect(listDevices(states).map((d) => d.clientId)).toEqual([
      10, 20, 30, 40, 50,
    ]);
    expect(otherDevices(states, 10).map((d) => d.clientId)).toEqual([
      20, 30, 40, 50,
    ]);
    expect(otherDevices(states, 20).map((d) => d.clientId)).toEqual([
      10, 30, 40, 50,
    ]);
  });

  it("사람은 참여자 id로 묶고, 나를 맨 앞에, 나머지는 닉네임 순으로 둔다", () => {
    expect(groupPeople(states, 10)).toEqual([
      { ...me, clientIds: [10], isMe: true },
      { ...minji, clientIds: [20, 30], isMe: false },
      { ...junho, clientIds: [50], isMe: false },
    ]);
  });

  it("내가 다른 기기로도 들어와 있으면 한 사람으로 본다", () => {
    const people = groupPeople(states, 30);
    expect(people[0]).toEqual({ ...minji, clientIds: [20, 30], isMe: true });
    expect(people).toHaveLength(3);
  });

  it("그릴 커서는 참여자를 아는 기기의 커서다", () => {
    expect(remoteCursors(otherDevices(states, 10))).toEqual([
      {
        clientId: 30,
        nickname: "민지",
        color: "#DB2777",
        position: { lat: 37.5, lng: 127 },
        t: 5,
        chat: null,
      },
    ]);
  });

  it("남이 끄는 핀과 남이 고른 핀을 핀 id로 찾는다", () => {
    const devices = otherDevices(states, 10);
    const any = () => true;
    expect(remoteDrags(devices, any)).toEqual(
      new Map([
        [
          "pin-2",
          { clientId: 50, position: { lat: 35, lng: 129 }, color: "#047857" },
        ],
      ]),
    );
    expect(remoteSelections(devices)).toEqual(new Map([["pin-1", "#DB2777"]]));
  });

  it("끌 수 없는 핀(카카오 핀)의 drag는 받지 않는다", () => {
    const devices = otherDevices(states, 10);
    expect(remoteDrags(devices, (pinId) => pinId !== "pin-2").size).toBe(0);
  });

  it("두 기기가 같은 핀을 끌거나 고르면 clientId가 작은 쪽을 쓴다", () => {
    const both = new Map<number, unknown>([
      [
        9,
        {
          participant: junho,
          drag: { pinId: "p", lat: 1, lng: 1 },
          selection: "p",
        },
      ],
      [
        3,
        {
          participant: minji,
          drag: { pinId: "p", lat: 2, lng: 2 },
          selection: "p",
        },
      ],
    ]);
    const devices = otherDevices(both, 0);
    expect(remoteDrags(devices, () => true).get("p")?.clientId).toBe(3);
    expect(remoteSelections(devices).get("p")).toBe("#DB2777");
  });
});

describe("기기 두 대로 주고받기", () => {
  let group: Awareness[] = [];

  afterEach(() => {
    destroyAwareness(...group);
    group = [];
  });

  it("y-protocols의 Awareness를 그대로 넘길 수 있다", () => {
    group = createAwarenessGroup(1);
    const like: AwarenessLike = group[0]!;
    expect(like.clientID).toBe(group[0]!.clientID);
  });

  it("한쪽이 필드마다 보낸 값을 다른 쪽이 읽는다. 나가면 사라진다", () => {
    group = createAwarenessGroup(3);
    const [a, b, c] = group as [Awareness, Awareness, Awareness];
    setPresenceField(a, "participant", minji);
    setPresenceField(a, "cursor", { lat: 37.5, lng: 127, t: 1 });
    setPresenceField(b, "participant", minji);
    setPresenceField(c, "participant", junho);

    // 커서만 바꿔도 참여자는 남는다(필드마다 보낸다).
    setPresenceField(a, "cursor", { lat: 37.6, lng: 127.1, t: 2 });
    expect(remoteCursors(otherDevices(c.getStates(), c.clientID))).toEqual([
      expect.objectContaining({
        clientId: a.clientID,
        position: { lat: 37.6, lng: 127.1 },
      }),
    ]);
    expect(
      groupPeople(c.getStates(), c.clientID).map((p) => [
        p.nickname,
        p.clientIds.length,
      ]),
    ).toEqual([
      ["준호", 1],
      ["민지", 2],
    ]);

    setPresenceField(a, "cursor", null);
    expect(remoteCursors(otherDevices(c.getStates(), c.clientID))).toEqual([]);

    leave(b, [a, c]);
    expect(
      groupPeople(c.getStates(), c.clientID).find((p) => p.id === minji.id)
        ?.clientIds,
    ).toEqual([a.clientID]);
  });

  it("커서와 drag를 갱신 한 번으로 보낸다. 다른 필드는 남는다", () => {
    group = createAwarenessGroup(2);
    const [a, b] = group as [Awareness, Awareness];
    setPresenceField(a, "participant", minji);
    const updates = vi.fn();
    b.on("update", updates);

    setPresenceFields(a, {
      cursor: { lat: 37, lng: 127, t: 1 },
      drag: { pinId: "pin-1", lat: 37, lng: 127 },
    });
    expect(updates).toHaveBeenCalledOnce();
    expect(parsePresence(b.getStates().get(a.clientID))).toMatchObject({
      participant: minji,
      cursor: { lat: 37, lng: 127, t: 1 },
      drag: { pinId: "pin-1", lat: 37, lng: 127 },
    });
  });

  it("끄던 기기가 나가면 그 drag도 사라진다", () => {
    group = createAwarenessGroup(2);
    const [a, b] = group as [Awareness, Awareness];
    setPresenceFields(a, { drag: { pinId: "pin-1", lat: 37, lng: 127 } });
    const drags = () =>
      remoteDrags(otherDevices(b.getStates(), b.clientID), () => true);
    expect(drags().has("pin-1")).toBe(true);
    leave(a, [b]);
    expect(drags().size).toBe(0);
  });

  it("상태를 지운 기기(연결을 끊음)는 setPresenceFields로 다시 살리지 않는다", () => {
    group = createAwarenessGroup(1);
    const [a] = group as [Awareness];
    a.setLocalState(null);
    setPresenceFields(a, { cursor: null });
    expect(a.getLocalState()).toBeNull();
  });
});

describe("여행 정보 고침 알림", () => {
  let group: Awareness[] = [];
  afterEach(() => {
    destroyAwareness(...group);
    group = [];
  });

  it("다른 기기가 고쳤다고 알리면 새 값으로 본다", () => {
    group = createAwarenessGroup(2);
    const [a, b] = group as [Awareness, Awareness];
    let seen = remoteTripRevisions(b.getStates(), b.clientID);
    expect(seen.size).toBe(0);

    announceTripRevision(a, 1000);
    const current = remoteTripRevisions(b.getStates(), b.clientID);
    expect(current).toEqual(new Map([[a.clientID, 1000]]));
    expect(hasNewTripRevision(seen, current)).toBe(true);
    seen = current;

    // 내 값과 같은 값을 다시 보면 새것이 아니다.
    expect(
      hasNewTripRevision(seen, remoteTripRevisions(b.getStates(), b.clientID)),
    ).toBe(false);
    // 내가 알린 값은 보지 않는다.
    announceTripRevision(b, 2000);
    expect(remoteTripRevisions(b.getStates(), b.clientID)).toEqual(seen);
  });

  it("같은 값을 가진 기기가 나갔다 다시 들어오면 새것으로 본다", () => {
    const seen = new Map([[1, 1000]]);
    expect(hasNewTripRevision(seen, new Map())).toBe(false);
    expect(hasNewTripRevision(new Map(), new Map([[1, 1000]]))).toBe(true);
  });

  it("숫자가 아닌 값은 읽지 않는다", () => {
    const states = new Map<number, unknown>([
      [1, { tripRevision: "x" }],
      [2, { tripRevision: Infinity }],
      [3, { tripRevision: 5 }],
      [4, null],
    ]);
    expect(remoteTripRevisions(states, 9)).toEqual(new Map([[3, 5]]));
  });
});
