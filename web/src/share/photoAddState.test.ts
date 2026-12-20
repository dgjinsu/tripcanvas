import { describe, expect, it } from "vitest";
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

  it("새로 연 문서에 넣은 핀이 없으면 다시 누르게 한다", () => {
    expect(photoAddState(input({ pending: ["a"] }))).toEqual({
      kind: "ready",
      count: 2,
    });
  });
});
