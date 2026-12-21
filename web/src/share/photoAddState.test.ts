import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addCandidates } from "../collab/candidates";
import { hasDeleteRecord } from "../collab/deletedPins";
import { deletePin, readPins } from "../collab/pins";
import { tripMaps } from "../collab/tripDoc";
import { photoSpotPin } from "../photos/photoSpots";
import type { ConnectionState } from "../realtime/tripConnection";
import { photoAddState, type PhotoAddInput } from "./photoAddState";

const SYNCED: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};

function input(fields: Partial<PhotoAddInput> = {}): PhotoAddInput {
  return {
    ready: 2,
    pending: null,
    connection: SYNCED,
    hasUnsent: false,
    pinIds: new Set(),
    deleted: new Set(),
    opensToEdit: true,
    ...fields,
  };
}

describe("사진 공유의 넣기 단계", () => {
  it("서버와 맞추기 전에는 누를 수 없다", () => {
    expect(
      photoAddState(input({ connection: { ...SYNCED, status: "connecting" } })),
    ).toEqual({ kind: "wait", reason: "connecting" });
    expect(
      photoAddState(
        input({ connection: { ...SYNCED, status: "disconnected" } }),
      ),
    ).toEqual({ kind: "wait", reason: "disconnected" });
    expect(
      photoAddState(input({ connection: { ...SYNCED, readOnly: true } })),
    ).toEqual({ kind: "wait", reason: "readOnly" });
  });

  it("고른 곳이 없으면 기다리고, 있으면 그 수만큼 넣는다", () => {
    expect(photoAddState(input({ ready: 0 }))).toEqual({
      kind: "wait",
      reason: "pick",
    });
    expect(photoAddState(input())).toEqual({ kind: "ready", count: 2 });
  });

  it("넣은 핀이 문서에 있고 서버가 받았을 때만 끝났다고 한다", () => {
    const pending = ["a", "b"];
    const pinIds = new Set(pending);
    expect(photoAddState(input({ pending, pinIds, hasUnsent: true }))).toEqual({
      kind: "sending",
    });
    expect(photoAddState(input({ pending, pinIds }))).toEqual({
      kind: "done",
    });
    // 남이 그사이 하나를 지웠어도 같은 변경이다.
    expect(photoAddState(input({ pending, pinIds: new Set(["b"]) }))).toEqual({
      kind: "done",
    });
  });

  it("끊기면 이 기기에 남았는지 나눠 알린다", () => {
    const pending = ["a"];
    const offline = { ...SYNCED, status: "disconnected" as const };
    expect(
      photoAddState(
        input({ pending, pinIds: new Set(pending), connection: offline }),
      ),
    ).toEqual({ kind: "offline", savedHere: true });
    expect(
      photoAddState(
        input({
          pending,
          pinIds: new Set(pending),
          connection: { ...offline, localLoaded: false },
        }),
      ),
    ).toEqual({ kind: "offline", savedHere: false });
    expect(
      photoAddState(
        input({
          pending,
          pinIds: new Set(pending),
          connection: offline,
          opensToEdit: false,
        }),
      ),
    ).toEqual({ kind: "offline", savedHere: false });
    // 새 문서를 여는 중이면 핀이 없어도 보내는 중이다.
    expect(
      photoAddState(
        input({ pending, connection: { ...SYNCED, status: "connecting" } }),
      ),
    ).toEqual({ kind: "sending" });
  });

  it("새로 연 문서에 넣은 핀이 없으면 저장본을 다 읽고 보낼 것이 없을 때만 다시 누르게 한다", () => {
    expect(photoAddState(input({ pending: ["a"] }))).toEqual({
      kind: "ready",
      count: 2,
    });
    // 저장본이 늦게 실리면 옛 핀이 뒤에 나타난다. 다시 넣으면 두 벌이 된다.
    expect(
      photoAddState(
        input({
          pending: ["a"],
          connection: { ...SYNCED, localLoaded: false },
        }),
      ),
    ).toEqual({ kind: "sending" });
    expect(photoAddState(input({ pending: ["a"], hasUnsent: true }))).toEqual({
      kind: "sending",
    });
  });

  it("넣은 핀을 남이 지웠으면 서버에 간 것이라 끝났다고 한다", () => {
    expect(
      photoAddState(input({ pending: ["a", "b"], deleted: new Set(["b"]) })),
    ).toEqual({ kind: "done" });
  });

  it("두 문서: 넣은 핀을 남이 모두 지워 합쳐도 다시 넣게 하지 않는다", () => {
    const mine = new Y.Doc();
    const theirs = new Y.Doc();
    const results = addCandidates(
      mine,
      [
        photoSpotPin(
          { lat: 37.5666, lng: 126.9781 },
          "12월 18일 사진",
          "other",
        ),
        photoSpotPin(
          { lat: 35.1587, lng: 129.1604 },
          "12월 19일 사진",
          "other",
        ),
      ],
      { participantId: "p-me", origin: Symbol("공유") },
    );
    const pending = results.map((result) => result.pinId);
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine));
    for (const pinId of pending) {
      deletePin(theirs, pinId, {
        participantId: "p-them",
        origin: Symbol("남"),
        now: () => 1_000,
      });
    }
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs));
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine));

    expect(readPins(mine)).toEqual([]);
    expect(tripMaps(mine).deletedPins.toJSON()).toEqual(
      tripMaps(theirs).deletedPins.toJSON(),
    );
    expect(tripMaps(mine).pins.toJSON()).toEqual(
      tripMaps(theirs).pins.toJSON(),
    );
    const deleted = new Set(
      pending.filter((pinId) => hasDeleteRecord(mine, pinId)),
    );
    expect(
      photoAddState(
        input({
          pending,
          pinIds: new Set(readPins(mine).map((pin) => pin.id)),
          deleted,
        }),
      ),
    ).toEqual({ kind: "done" });
  });
});
