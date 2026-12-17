// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  type Awareness,
} from "y-protocols/awareness";
import type { LatLng } from "../map/mapView";
import {
  createAwarenessGroup,
  destroyAwareness,
  leave,
} from "../test/awarenessPair";
import { createFakeMapView, type FakeMapView } from "../test/fakeMapView";
import { setPresenceField, type AwarenessChanges } from "./awareness";
import {
  createFollowSession,
  LOOP_LIMIT_MS,
  RELEASE_DELAY_MS,
  type FollowSession,
} from "./followSession";
import { startLocalPointer, type LocalPointer } from "./senders";

const people = [
  { id: "p-minji", nickname: "민지", color: "#DB2777" },
  { id: "p-junho", nickname: "준호", color: "#047857" },
  { id: "p-sua", nickname: "수아", color: "#7C3AED" },
];

/** 카카오에서 받은 좌표. 접속 상태로 나가면 안 된다 */
const KAKAO: LatLng = { lat: 35.10123, lng: 129.02987 };
const KAKAO_B: LatLng = { lat: 35.20456, lng: 129.12765 };
const FAR: LatLng = { lat: 36.5, lng: 128.5 };

interface Device {
  awareness: Awareness;
  map: FakeMapView;
  session: FollowSession;
  pins: Map<string, LatLng>;
  pointer: LocalPointer;
  detach: () => void;
}

let group: Awareness[] = [];
let devices: Device[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const { detach } of devices) {
    detach();
  }
  devices = [];
  destroyAwareness(...group);
  group = [];
  vi.useRealTimers();
});

/** 사람 수만큼 기기를 연다. owners로 같은 사람의 기기를 여럿 둔다 */
function open(...owners: number[]): Device[] {
  group = createAwarenessGroup(owners.length);
  devices = group.map((awareness, i) => {
    setPresenceField(awareness, "participant", people[owners[i]!]!);
    const map = createFakeMapView();
    // 화면보다 먼 자리로는 바로 옮긴다. 크기를 없애 늘 바로 옮기게 한다.
    resize(map, 0);
    const pointer = startLocalPointer({
      map,
      send: (fields) => {
        for (const [key, value] of Object.entries(fields)) {
          setPresenceField(awareness, key as "cursor", value as null);
        }
      },
    });
    const session = createFollowSession({
      awareness,
      fitPadding: 80,
      onAppMove: pointer.rest,
    });
    const pins = new Map([
      ["pin-a", KAKAO],
      ["pin-b", KAKAO_B],
    ]);
    session.setPins({
      positionOf: (id) => pins.get(id) ?? null,
      positions: () => [...pins.values()],
      settled: () => true,
    });
    const detachSession = session.attach(map);
    const detach = () => {
      detachSession();
      pointer.stop();
    };
    return { awareness, map, session, pins, pointer, detach };
  });
  return devices;
}

const tick = (ms = 200) => vi.advanceTimersByTime(ms);
const stateOf = (device: Device, seenBy: Device) =>
  seenBy.awareness.getStates().get(device.awareness.clientID);
const center = (device: Device) => device.map.getView().center;

/** 기기 사이의 전달을 멈춘다. 돌려준 함수를 부르면 밀린 갱신을 보낸 차례대로 모두 전한다 */
function holdUpdates(all: Device[]): () => void {
  const queue: { from: Awareness; update: Uint8Array }[] = [];
  for (const { awareness } of all) {
    // createAwarenessGroup이 단 바로 넘기기를 뗀다.
    awareness._observers.delete("update");
    awareness.on("update", (changes: AwarenessChanges, origin: unknown) => {
      if (origin !== "held") {
        const ids = [...changes.added, ...changes.updated, ...changes.removed];
        queue.push({
          from: awareness,
          update: encodeAwarenessUpdate(awareness, ids),
        });
      }
    });
  }
  return () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      for (const { awareness } of all) {
        if (awareness !== item.from) {
          applyAwarenessUpdate(awareness, item.update, "held");
        }
      }
    }
  };
}

function press(
  map: FakeMapView,
  type: "pointerdown" | "pointerup",
  pointerId = 1,
) {
  // 지도 상자가 문서에 붙어 있지 않아 떼기는 창으로 바로 보낸다.
  const target = type === "pointerup" ? window : map.container;
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, buttons: 1, pointerId }),
  );
}

function resize(map: FakeMapView, size: number) {
  for (const key of ["clientWidth", "clientHeight"]) {
    Object.defineProperty(map.container, key, {
      value: size,
      configurable: true,
    });
  }
}

/** 지도 위에 포인터를 두고 커서가 나갈 때까지 기다린다 */
function hover(device: Device, x: number, y: number) {
  device.map.container.dispatchEvent(
    new PointerEvent("pointermove", { clientX: x, clientY: y }),
  );
  tick();
}

describe("따라가기", () => {
  it("끌면 가운데와 확대를, 핀이면 내가 찾은 위치를, 맞추기면 내 핀을 따라간다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    junho.session.start("p-minji");
    expect(junho.session.getSnapshot().leader).toEqual(people[0]);
    expect(minji.session.getSnapshot().followers).toEqual([people[1]]);

    minji.map.userDrag(FAR);
    tick();
    expect(center(junho)).toEqual(FAR);
    minji.map.userZoom(3);
    tick();
    expect(junho.map.getView()).toEqual({ center: FAR, level: 3 });

    // 준호의 화면이 찾은 위치는 민지와 조금 다를 수 있다.
    junho.pins.set("pin-a", { lat: 35.1013, lng: 129.0299 });
    minji.session.move.toPin("pin-a", KAKAO, 4);
    tick();
    expect(junho.map.getView()).toEqual({
      center: { lat: 35.1013, lng: 129.0299 },
      level: 4,
    });

    minji.session.move.fitFirst([KAKAO, KAKAO_B]);
    tick();
    expect(junho.map.fitBounds).toHaveBeenLastCalledWith(
      [...junho.pins.values()],
      80,
    );
    // 남을 따라 움직인 지도를 내가 움직인 것으로 보지 않는다.
    expect(junho.session.getSnapshot().leader).toEqual(people[0]);
  });

  it("따라오는 사람이 있을 때만 보내고, 마지막 사람이 멈추거나 나가면 비운다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    minji.map.userDrag(FAR);
    tick();
    expect(stateOf(minji, junho)).not.toHaveProperty("view");

    junho.session.start("p-minji");
    expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "free", ...FAR });
    junho.session.stop();
    expect(stateOf(minji, junho)?.view).toBeNull();
    expect(minji.session.getSnapshot().followers).toEqual([]);

    junho.session.start("p-minji");
    leave(junho.awareness, [minji.awareness]);
    expect(stateOf(minji, minji)?.view).toBeNull();
  });

  it("지도를 1초 끌어도 초당 10번을 넘지 않는다. 마지막 자리는 꼭 간다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    junho.session.start("p-minji");
    const updates = vi.fn();
    junho.awareness.on("update", updates);
    for (let i = 1; i <= 120; i += 1) {
      minji.map.userDrag({ lat: 36 + i / 1000, lng: 128 });
      vi.advanceTimersByTime(1000 / 120);
    }
    tick();
    expect(updates.mock.calls.length).toBeLessThanOrEqual(12);
    expect(updates.mock.calls.length).toBeGreaterThan(5);
    expect(center(junho).lat).toBeCloseTo(36.12);
  });

  it("사람에게 기기가 여럿이면 커서를 나중에 움직인 기기를 따르고, 그 기기가 나가면 멈춘다", () => {
    const [laptop, phone, junho] = open(0, 0, 1) as [Device, Device, Device];
    const cursor = { lat: 37, lng: 127 };
    // 보낸 시각은 기기마다 다르다. 도착한 차례로 정한다.
    setPresenceField(phone.awareness, "cursor", { ...cursor, t: 900 });
    setPresenceField(laptop.awareness, "cursor", { ...cursor, t: 100 });
    junho.session.start("p-minji");
    expect(stateOf(junho, laptop)?.following).toBe(laptop.awareness.clientID);

    // 따라가는 중에 다른 기기에서 커서를 움직여도 바꾸지 않는다.
    setPresenceField(phone.awareness, "cursor", { ...cursor, t: 901 });
    leave(laptop.awareness, [junho.awareness, phone.awareness]);
    expect(junho.session.getSnapshot()).toMatchObject({
      leader: null,
      stopped: { nickname: "민지", reason: "gone" },
    });
    expect(stateOf(junho, phone)?.following).toBeNull();
    junho.session.clearStopped();
    expect(junho.session.getSnapshot().stopped).toBeNull();
  });

  it("남을 따라가는 기기의 커서는 움직인 차례로 세지 않는다", () => {
    const all = open(0, 0, 1, 2) as [Device, Device, Device, Device];
    const [laptop, phone, junho, sua] = all;
    laptop.session.start("p-junho");
    setPresenceField(phone.awareness, "cursor", { lat: 37, lng: 127, t: 1 });
    // 준호가 끌자 노트북의 멈춘 포인터 아래 장소가 바뀌어 커서가 다시 나갔다.
    setPresenceField(laptop.awareness, "cursor", { lat: 36, lng: 127, t: 2 });
    sua.session.start("p-minji");
    expect(stateOf(sua, junho)?.following).toBe(phone.awareness.clientID);
  });

  it("내가 끌거나 확대하거나 핀으로 옮기면 멈춘다. 안내는 띄우지 않는다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    const moves: (() => void)[] = [
      () => junho.map.userDrag(KAKAO_B),
      () => junho.map.userZoom(2),
      () => junho.session.move.toPin("pin-a", KAKAO),
      () => junho.session.move.toPlace(KAKAO, 4),
      () => junho.session.move.toDay([KAKAO]),
      () => junho.session.move.toAll([KAKAO]),
      () => junho.session.move.toCursor(KAKAO),
    ];
    for (const move of moves) {
      junho.session.start("p-minji");
      expect(junho.session.getSnapshot().leader).not.toBeNull();
      move();
      expect(junho.session.getSnapshot()).toMatchObject({
        leader: null,
        stopped: null,
      });
      const before = junho.map.getView();
      minji.map.userDrag(FAR);
      tick();
      expect(junho.map.getView()).toEqual(before);
      minji.map.userDrag({ lat: 36, lng: 128 });
    }
  });

  it("못 찾은 핀이면 그대로 있고, 찾으면 그때 옮긴다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    junho.pins.delete("pin-a");
    junho.session.start("p-minji");
    const before = junho.map.getView();
    minji.session.move.toPin("pin-a", KAKAO);
    tick();
    expect(junho.map.getView()).toEqual(before);

    junho.session.setPins({
      positionOf: () => KAKAO,
      positions: () => [KAKAO],
      settled: () => true,
    });
    expect(center(junho)).toEqual(KAKAO);
    // 한 번 옮긴 뒤에는 핀 목록이 바뀌어도 다시 옮기지 않는다.
    junho.session.setPins({
      positionOf: () => KAKAO_B,
      positions: () => [KAKAO_B],
      settled: () => true,
    });
    expect(center(junho)).toEqual(KAKAO);
  });

  it("핀을 기다리는 동안 핀 목록이 바뀌어도 내 커서는 그대로다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    const missing = {
      positionOf: () => null,
      positions: () => [],
      settled: () => false,
    };
    junho.session.setPins(missing);
    junho.session.start("p-minji");
    minji.session.move.toPin("pin-a", KAKAO);
    hover(junho, 120, 90);
    junho.session.setPins({ ...missing });
    tick();
    expect(stateOf(junho, minji)?.cursor).not.toBeNull();
  });

  it("옮기던 중에 다른 사람을 따라가면 앞사람 자리로 가지 않는다", () => {
    const [minji, junho] = open(0, 1, 2) as [Device, Device, Device];
    minji.map.userDrag({ lat: 36, lng: 128 });
    junho.session.start("p-minji");
    resize(junho.map, 1000);
    minji.map.userDrag({ lat: 36, lng: 128.02 });
    tick(150);
    junho.session.start("p-sua");
    const before = center(junho);
    tick(1000);
    expect(center(junho)).toEqual(before);
  });

  it("핀을 다 찾기 전에는 맞추지 않고, 다 찾으면 모든 핀에 맞춘다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    junho.session.setPins({
      positionOf: () => KAKAO,
      positions: () => [KAKAO],
      settled: () => false,
    });
    minji.session.move.fitFirst([KAKAO, KAKAO_B]);
    junho.session.start("p-minji");
    tick();
    expect(junho.map.fitBounds).not.toHaveBeenCalled();

    junho.session.setPins({
      positionOf: () => KAKAO,
      positions: () => [KAKAO, KAKAO_B],
      settled: () => true,
    });
    expect(junho.map.fitBounds).toHaveBeenCalledWith([KAKAO, KAKAO_B], 80);
  });

  it("내가 누르고 있는 동안은 지도를 옮기지 않고, 손을 뗀 뒤 마지막 값으로 옮긴다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    junho.session.start("p-minji");
    const before = junho.map.getView();
    press(junho.map, "pointerdown");
    minji.map.userDrag({ lat: 36, lng: 128 });
    tick();
    minji.map.userDrag(FAR);
    tick();
    expect(junho.map.getView()).toEqual(before);

    press(junho.map, "pointerup");
    expect(junho.map.getView()).toEqual(before);
    vi.advanceTimersByTime(RELEASE_DELAY_MS);
    expect(center(junho)).toEqual(FAR);
  });

  it("가까운 자리로는 매 프레임 조금씩 옮기고, 누르면 멈췄다가 떼면 마저 간다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    minji.map.userDrag({ lat: 36, lng: 128 });
    junho.session.start("p-minji");
    expect(center(junho)).toEqual({ lat: 36, lng: 128 });

    resize(junho.map, 1000);
    junho.map.setView.mockClear();
    minji.map.userDrag({ lat: 36, lng: 128.02 });
    tick(150);
    expect(junho.map.setView.mock.calls.length).toBeGreaterThan(3);
    const middle = center(junho);
    expect(middle.lng).toBeGreaterThan(128);
    expect(middle.lng).toBeLessThan(128.02);

    press(junho.map, "pointerdown");
    tick(1000);
    expect(center(junho)).toEqual(middle);
    press(junho.map, "pointerup");
    tick(3000);
    expect(center(junho)).toEqual({ lat: 36, lng: 128.02 });
    expect(junho.session.getSnapshot().leader).toEqual(people[0]);

    // 멈추면 가던 길도 멈춘다.
    minji.map.userDrag({ lat: 36, lng: 128 });
    tick(150);
    junho.session.stop();
    const stopped = center(junho);
    tick(1000);
    expect(center(junho)).toEqual(stopped);
  });

  it("손을 뗀 뒤에 할 일은 떼고 나서 한 번만 하고, 그 전에 지도를 움직이면 버린다", () => {
    const [me] = open(0) as [Device];
    const run = vi.fn();

    press(me.map, "pointerdown");
    me.session.afterRelease(run);
    tick(1000);
    press(me.map, "pointerup");
    expect(run).not.toHaveBeenCalled();
    tick(RELEASE_DELAY_MS);
    expect(run).toHaveBeenCalledTimes(1);

    press(me.map, "pointerdown");
    me.session.afterRelease(run);
    me.map.userDrag(FAR);
    press(me.map, "pointerup");
    tick(1000);
    expect(run).toHaveBeenCalledTimes(1);

    // 우클릭처럼 누르고 있지 않으면 잠깐 뒤에 한다.
    me.session.afterRelease(run);
    tick(RELEASE_DELAY_MS);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("손가락 둘 중 하나만 떼면 아직 누르는 중이다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    junho.session.start("p-minji");
    const before = junho.map.getView();
    press(junho.map, "pointerdown", 1);
    press(junho.map, "pointerdown", 2);
    minji.map.userDrag(FAR);
    press(junho.map, "pointerup", 2);
    tick(1000);
    expect(junho.map.getView()).toEqual(before);

    press(junho.map, "pointerup", 1);
    tick();
    expect(center(junho)).toEqual(FAR);
  });

  it("남을 따라 지도를 옮긴 뒤에는 처음 맞추기를 하지 않는다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    minji.map.userDrag(FAR);
    junho.session.start("p-minji");
    tick();
    junho.session.move.fitFirst([KAKAO]);
    junho.session.move.showRegion(KAKAO, 8);
    expect(junho.map.fitBounds).not.toHaveBeenCalled();
    expect(center(junho)).toEqual(FAR);
  });

  it("상대가 아직 보낸 지도가 없으면 처음 맞추기를 그대로 한다", () => {
    const [, junho] = open(0, 1) as [Device, Device];
    junho.session.start("p-minji");
    junho.session.move.fitFirst([KAKAO]);
    expect(junho.map.fitBounds).toHaveBeenCalledWith([KAKAO], 80);
    expect(junho.session.getSnapshot().leader).toEqual(people[0]);
  });

  it("접속해 있지 않은 사람이나 접속 상태가 없는 화면에서는 아무 일도 없다", () => {
    const [minji] = open(0, 1) as [Device, Device];
    minji.session.start("p-none");
    expect(minji.session.getSnapshot().leader).toBeNull();

    const map = createFakeMapView();
    const alone = createFollowSession({ awareness: null, fitPadding: 80 });
    const detach = alone.attach(map);
    alone.start("p-minji");
    alone.move.toPin("pin-a", KAKAO);
    expect(map.getView().center).toEqual(KAKAO);
    detach();
  });
});

describe("서로 따라가기", () => {
  const leaders = (all: Device[]) =>
    all.map((d) => d.session.getSnapshot().leader?.id ?? null);

  it("나를 따라오던 사람을 따라가면 상대가 멈추고 나만 따라간다", () => {
    const all = open(0, 1) as [Device, Device];
    const [minji, junho] = all;
    junho.session.start("p-minji");
    minji.session.start("p-junho");
    expect(leaders(all)).toEqual(["p-junho", null]);
    expect(junho.session.getSnapshot().stopped).toEqual({
      nickname: "민지",
      reason: "mutual",
    });

    junho.map.userDrag(FAR);
    tick();
    expect(center(minji)).toEqual(FAR);

    // 다시 바꿔 따라가도 나중에 시작한 쪽이 남는다.
    junho.session.start("p-minji");
    expect(leaders(all)).toEqual([null, "p-minji"]);
  });

  it("세 사람이 고리를 이루면 나중에 시작한 사람 앞의 사람이 멈춘다", () => {
    const all = open(0, 1, 2);
    const [minji, junho, sua] = all as [Device, Device, Device];
    junho.session.start("p-minji");
    sua.session.start("p-junho");
    expect(leaders(all)).toEqual([null, "p-minji", "p-junho"]);
    minji.session.start("p-sua");
    expect(leaders(all)).toEqual(["p-sua", null, "p-junho"]);

    junho.map.userDrag(FAR);
    tick();
    tick();
    // 이어서 따라간다: 준호 → 수아 → 민지.
    expect(center(sua)).toEqual(FAR);
    expect(center(minji)).toEqual(FAR);
  });

  it("서로의 시작이 닿기 전에 함께 시작하면 둘 다 멈춘다. 지도가 떨리지 않는다", () => {
    const all = open(0, 1) as [Device, Device];
    const [minji, junho] = all;
    const deliver = holdUpdates(all);
    junho.session.start("p-minji");
    minji.session.start("p-junho");
    expect(leaders(all)).toEqual(["p-junho", "p-minji"]);
    deliver();
    expect(leaders(all)).toEqual([null, null]);

    // 멈춘 뒤에는 다시 시작할 수 있다.
    junho.session.start("p-minji");
    deliver();
    expect(leaders(all)).toEqual([null, "p-minji"]);
  });

  it("바로 앞사람이 바뀌지 않아 놓친 고리도 시간이 지나면 끊는다", () => {
    const all = open(0, 1, 2);
    const [minji, junho, sua] = all as [Device, Device, Device];
    const id = (device: Device) => device.awareness.clientID;
    junho.session.start("p-minji");
    // 수아의 상태가 늦게 와서, 민지가 수아를 따라가기 시작할 때는 고리로 보이지 않았다.
    setPresenceField(minji.awareness, "following", id(sua));
    expect(junho.session.getSnapshot().leader).not.toBeNull();
    setPresenceField(sua.awareness, "following", id(junho));
    tick(LOOP_LIMIT_MS - 100);
    expect(junho.session.getSnapshot().leader).not.toBeNull();
    tick();
    expect(junho.session.getSnapshot()).toMatchObject({
      leader: null,
      stopped: { nickname: "민지", reason: "mutual" },
    });
  });

  it("잠깐 보이다 사라진 고리로는 멈추지 않는다", () => {
    const [minji, junho, sua] = open(0, 1, 2) as [Device, Device, Device];
    const id = (device: Device) => device.awareness.clientID;
    junho.session.start("p-minji");
    setPresenceField(minji.awareness, "following", id(sua));
    setPresenceField(sua.awareness, "following", id(junho));
    tick();
    setPresenceField(sua.awareness, "following", null);
    tick(LOOP_LIMIT_MS * 2);
    expect(junho.session.getSnapshot().leader).toEqual(people[0]);
  });
});

describe("카카오 좌표는 접속 상태로 나가지 않는다(결정 0007, 0048)", () => {
  /** 준호가 받은 민지의 상태를 모두 글로 모은다 */
  function record() {
    const [minji, junho] = open(0, 1) as [Device, Device];
    junho.session.start("p-minji");
    const seen: string[] = [];
    junho.awareness.on("change", () =>
      seen.push(JSON.stringify(stateOf(minji, junho))),
    );
    return { minji, junho, seen: () => seen.join("\n") };
  }
  const expectClean = (text: string) => {
    for (const { lat, lng } of [KAKAO, KAKAO_B]) {
      expect(text).not.toContain(String(lat));
      expect(text).not.toContain(String(lng));
    }
  };

  it("핀으로 옮기면 핀 id와 확대만 보낸다. 그 뒤 확대만 해도 같다", () => {
    const { minji, seen } = record();
    minji.session.move.toPin("pin-a", KAKAO);
    tick();
    minji.map.userZoom(3);
    tick();
    // 포인터 쪽으로 확대하면 가운데가 움직인다. 커서와 함께 보면 원래 가운데를 되살릴 수 있다.
    minji.map.userZoom(2, { lat: 35.1012, lng: 129.03 });
    tick();
    expect(seen()).toContain('"view":{"kind":"pin","pinId":"pin-a","level":2}');
    expect(seen()).not.toContain('"lat"');
    expectClean(seen());
  });

  it("핀이 하나뿐이어도 맞추기는 자리를 보내지 않는다", () => {
    const { minji, seen } = record();
    minji.session.move.fitFirst([KAKAO]);
    tick();
    minji.map.userZoom(3);
    tick();
    expect(seen()).toContain('"view":{"kind":"fit"}');
    expect(seen()).not.toContain('"lat"');
  });

  it("검색 미리보기와 여행 지역으로 옮기면 앞의 값에 머문다", () => {
    const { minji, junho, seen } = record();
    minji.session.move.showRegion(KAKAO, 8);
    tick();
    expect(stateOf(minji, junho)?.view ?? null).toBeNull();

    minji.map.userDrag(FAR);
    tick();
    minji.session.move.toPlace(KAKAO_B, 4);
    tick();
    minji.map.userZoom(2);
    tick();
    expect(stateOf(minji, junho)?.view).toEqual({
      kind: "free",
      ...FAR,
      level: 8,
    });
    expect(center(junho)).toEqual(FAR);
    expectClean(seen());
  });

  it("고른 Day에 맞추면 앞의 값에 머물고, 맞춘 자리를 보내지 않는다", () => {
    const { minji, junho, seen } = record();
    minji.map.userDrag(FAR);
    tick();
    minji.session.move.toDay([KAKAO_B]);
    tick();
    minji.map.userZoom(2);
    tick();
    expect(stateOf(minji, junho)?.view).toMatchObject({
      kind: "free",
      ...FAR,
    });
    expect(center(junho)).toEqual(FAR);
    expectClean(seen());
  });

  it("고른 Day로 열면 모두 맞췄다고 보내지 않는다", () => {
    const { minji, junho, seen } = record();
    minji.session.move.fitFirstDay([KAKAO]);
    tick();
    expect(stateOf(minji, junho)?.view ?? null).toBeNull();
    expectClean(seen());
  });

  it("살짝 끌었다 놓고 확대해도 끈 것으로 세지 않는다", () => {
    const { minji, junho, seen } = record();
    minji.session.move.toPin("pin-a", KAKAO, 4);
    tick();
    minji.map.userDrag({ lat: KAKAO.lat, lng: KAKAO.lng + 0.00001 });
    minji.map.userZoom(2, { lat: KAKAO.lat + 0.01, lng: KAKAO.lng + 0.01 });
    tick();
    expect(stateOf(minji, junho)?.view).toEqual({
      kind: "pin",
      pinId: "pin-a",
      level: 2,
    });
    expect(seen()).not.toContain('"kind":"free"');
  });

  it("카카오 자리로 옮기거나 거기서 떠나면 멈춘 포인터의 커서를 비운다", () => {
    const { minji, junho } = record();
    const cursor = (): unknown => stateOf(minji, junho)?.cursor;
    const kakaoMoves = [
      () => minji.session.move.toPin("pin-a", KAKAO),
      // 떠날 때도 앞뒤 커서의 차이로 핀의 좌표가 드러난다.
      () => minji.session.move.toCursor(FAR),
      () => minji.session.move.toPlace(KAKAO_B, 4),
      () => minji.session.move.fitFirst([KAKAO]),
    ];
    for (const [i, move] of kakaoMoves.entries()) {
      // 지도가 멈춘 뒤 포인터를 넉넉히 움직여야 다시 보낸다.
      tick(1000);
      hover(minji, 120 + i * 40, 90);
      expect(cursor()).toMatchObject({ t: expect.any(Number) as number });
      move();
      tick();
      expect(cursor()).toBeNull();
    }
  });

  it("지도가 움직이는 동안과, 멈춘 뒤 포인터가 조금만 움직인 동안은 커서를 보내지 않는다", () => {
    const { minji, junho } = record();
    hover(minji, 120, 90);
    minji.session.move.toPin("pin-a", KAKAO);
    const cursors: unknown[] = [];
    junho.awareness.on("change", () => {
      const cursor = stateOf(minji, junho)?.cursor as unknown;
      if (cursor) {
        cursors.push(cursor);
      }
    });
    // 부드럽게 옮겨지는 동안 포인터가 크게 움직여도 쉰다.
    for (let i = 1; i <= 8; i += 1) {
      minji.map.moveTo({ lat: KAKAO.lat, lng: KAKAO.lng + (8 - i) / 1000 });
      hover(minji, 120 + i * 5, 90);
    }
    tick(1000);
    expect(cursors).toEqual([]);

    minji.session.move.toPin("pin-b", KAKAO_B);
    tick(1000);
    hover(minji, 165, 90);
    expect(cursors).toEqual([]);
    hover(minji, 220, 90);
    expect(cursors).toHaveLength(1);
  });

  it("끌었다가 카카오 자리로 돌아오면 가운데 대신 끌기 전의 값을 보낸다", () => {
    const { minji, junho, seen } = record();
    minji.session.move.toPin("pin-a", KAKAO, 1);
    const away = { lat: 35.2, lng: 129.1 };
    minji.map.userDrag(away);
    tick();
    expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "free" });
    minji.map.userDrag(KAKAO);
    tick();
    expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "pin" });
    minji.map.userDrag(away, KAKAO);
    tick();
    expectClean(seen());

    // 돌아온 자리에서 떠날 때도 커서를 비운다.
    tick(1000);
    hover(minji, 120, 90);
    hover(minji, 200, 90);
    expect(stateOf(minji, junho)?.cursor).not.toBeNull();
    minji.session.move.toCursor(FAR);
    tick();
    expect(stateOf(minji, junho)?.cursor).toBeNull();
  });

  it("화면 키보드로 지도 높이가 바뀌어 옮겨진 가운데는 사람이 끈 것으로 보지 않는다", () => {
    const { minji, junho, seen } = record();
    const away = { lat: 35.2, lng: 129.1 };
    const moves = [
      () => minji.session.move.toPin("pin-a", KAKAO, 1),
      () => minji.session.move.fitFirst([KAKAO]),
    ];
    for (const move of moves) {
      minji.map.resizeHeight(600);
      move();
      tick();
      const before: unknown = stateOf(minji, junho)?.view;
      // 끌었다가 돌아온 뒤 키보드가 올라오고 내려간다.
      minji.map.userDrag(away, KAKAO);
      tick();
      for (const height of [300, 600, 300, 600]) {
        minji.map.resizeHeight(height);
        tick();
        expect(stateOf(minji, junho)?.view).toEqual(before);
        expect(JSON.stringify(seen())).not.toContain(
          `"lat":${center(minji).lat}`,
        );
      }

      // 끌기 시작한 뒤 움직이기 전에 높이가 바뀐다.
      move();
      minji.map.userDragStart();
      minji.map.resizeHeight(300);
      tick();
      expect(stateOf(minji, junho)?.view).toEqual(before);
    }
    expectClean(seen());

    // 그 뒤 정말 끌면 보낸다.
    minji.map.userDrag(away);
    tick();
    expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "free" });
  });

  it("끌어 둔 자리는 화면 높이가 바뀌며 핀 자리를 지나가도 다시 보낸다", () => {
    const { minji, junho } = record();
    minji.session.move.toPin("pin-a", KAKAO, 1);
    const { map } = minji;
    const point = map.toPoint(KAKAO);
    // 높이를 300 줄이면 가운데가 150px 올라가 핀 자리에 온다.
    const spot = map.toLatLng({ x: point.x, y: point.y + 150 });
    map.userDrag(spot);
    tick();
    expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "free" });
    map.resizeHeight(300);
    tick();
    expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "pin" });
    map.resizeHeight(600);
    tick();
    expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "free" });
  });

  it("카카오 자리로 돌아온 뒤 확대해도 가운데를 보내지 않는다", () => {
    const { minji, junho } = record();
    const { map } = minji;
    const away = { lat: 35.2, lng: 129.1 };
    for (const keyboard of [false, true]) {
      map.resizeHeight(600);
      minji.session.move.toPin("pin-a", KAKAO, 3);
      const point = map.toPoint(KAKAO);
      map.userDrag(away, map.toLatLng({ x: point.x + 10, y: point.y }));
      if (keyboard) {
        map.resizeHeight(300);
      }
      tick();
      expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "pin" });
      map.userZoom(1);
      tick();
      expect(stateOf(minji, junho)?.view).toEqual({
        kind: "pin",
        pinId: "pin-a",
        level: 1,
      });
      map.userZoom(2, map.toLatLng({ x: 300, y: 100 }));
      tick();
      expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "pin" });
    }
  });

  it("지도 상자가 먼저 줄고 지도가 나중에 알아도 사람이 끈 것으로 보지 않는다", () => {
    const { minji, junho } = record();
    const { map } = minji;
    minji.session.move.toPin("pin-a", KAKAO, 1);
    tick();
    map.userDragStart();
    Object.defineProperty(map.container, "clientHeight", {
      configurable: true,
      value: 300,
    });
    const point = map.toPoint(KAKAO);
    map.moveTo(map.toLatLng({ x: point.x, y: point.y + 4 }));
    map.resizeHeight(300);
    tick();
    expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "pin" });
  });

  it("핀을 비켜 둔 지도 가운데도 보내지 않는다. 끌어서 그리로 돌아와도 같다", () => {
    const { minji, junho, seen } = record();
    const card = { top: 72, right: 0, bottom: 384, left: 0 };
    for (const level of [1, undefined]) {
      minji.session.move.toPin("pin-a", KAKAO, level, card);
      const aside = center(minji);
      expect(aside).not.toEqual(KAKAO);
      tick();
      expect(stateOf(minji, junho)?.view).toEqual({
        kind: "pin",
        pinId: "pin-a",
        level: 1,
      });
      minji.map.userDrag({ lat: 35.2, lng: 129.1 }, aside);
      tick();
      minji.map.userDrag({ lat: 35.2, lng: 129.1 }, KAKAO);
      tick();
      expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "pin" });
      expect(JSON.stringify(seen())).not.toContain(String(aside.lat));
    }
    minji.session.move.toPlace(KAKAO_B, 1, card);
    const aside = center(minji);
    minji.map.userDrag({ lat: 35.2, lng: 129.1 }, aside);
    tick();
    expect(JSON.stringify(seen())).not.toContain(String(aside.lat));
    expectClean(seen());
  });

  it("남을 따라 핀으로 옮기면 내 화면에서 덮인 자리를 비운다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    junho.session.setPinPadding((height) => ({
      top: 72,
      right: 0,
      bottom: height + 384,
      left: 0,
    }));
    junho.session.start("p-minji");
    minji.session.move.toPin("pin-a", KAKAO, 1);
    tick();
    expect(center(minji)).toEqual(KAKAO);
    expect(junho.map.toPoint(KAKAO).y).toBeCloseTo(300 - (384 - 72) / 2);
    // 비켜 둔 채 멈춘 뒤 핀 자리를 가운데로 끌어도 그 자리를 보내지 않는다.
    minji.session.start("p-junho");
    junho.map.userDrag({ lat: 35.2, lng: 129.1 }, KAKAO);
    tick();
    expect(stateOf(junho, minji)?.view).toMatchObject({ kind: "pin" });
  });

  it("따라가다 카카오 핀에서 떠날 때는 중간 자리를 거치지 않는다", () => {
    const [minji, junho] = open(0, 1) as [Device, Device];
    junho.session.start("p-minji");
    minji.session.move.toPin("pin-a", KAKAO, 1);
    tick();
    resize(junho.map, 1000);
    const near = { lat: KAKAO.lat, lng: KAKAO.lng + 0.01 };
    junho.map.setView.mockClear();
    minji.map.userDrag(near);
    tick();
    expect(junho.map.setView.mock.calls).toEqual([[near, 1]]);
    // 그다음부터는 부드럽게 옮긴다.
    minji.map.userDrag({ lat: near.lat, lng: near.lng + 0.01 });
    tick();
    expect(junho.map.setView.mock.calls.length).toBeGreaterThan(3);
  });

  it("사람이 정한 자리끼리 옮기면 커서를 비우지 않는다", () => {
    const { minji, junho } = record();
    minji.map.userDrag(FAR);
    hover(minji, 120, 90);
    minji.session.move.toCursor({ lat: 36, lng: 128 });
    tick();
    expect(stateOf(minji, junho)?.cursor).toMatchObject({
      t: expect.any(Number) as number,
    });
  });

  it("끌기 시작한 순간과 조금 끈 것은 보내지 않는다. 충분히 끌면 보낸다", () => {
    const { minji, junho, seen } = record();
    minji.session.move.toPin("pin-a", KAKAO, 1);
    tick();
    const perPx = 0.0001;
    const near = { lat: KAKAO.lat, lng: KAKAO.lng + 10 * perPx };
    minji.map.userDrag(KAKAO, near);
    tick();
    expect(stateOf(minji, junho)?.view).toMatchObject({ kind: "pin" });
    minji.map.userDrag(KAKAO, near, { lat: 35.2, lng: 129.1 });
    tick();
    expect(stateOf(minji, junho)?.view).toMatchObject({
      kind: "free",
      lat: 35.2,
      lng: 129.1,
    });
    expectClean(seen());
  });

  it("따라가다 멈춘 뒤에도, 멈춘 자리의 내 지도 가운데를 보내지 않는다", () => {
    const [minji, junho, sua] = open(0, 1, 2) as [Device, Device, Device];
    sua.session.start("p-junho");
    const seen: string[] = [];
    sua.awareness.on("change", () =>
      seen.push(JSON.stringify(stateOf(junho, sua))),
    );
    junho.session.move.toPin("pin-b", KAKAO_B);
    tick();
    junho.session.start("p-minji");
    // 준호가 지도를 누르는 동안 온 값은 아직 적용하지 않았다. 지도는 카카오 핀에 있다.
    press(junho.map, "pointerdown");
    minji.map.userDrag(FAR);
    tick();
    junho.session.stop();
    junho.map.userZoom(2);
    tick();
    expectClean(seen.join("\n"));
    expect(seen.at(-1)).toContain('"pinId":"pin-b"');
  });
});
