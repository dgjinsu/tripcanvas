import { describe, expect, it } from "vitest";
import type { CandidateResult } from "../collab/candidates";
import { place } from "../places/testPlaces";
import type { ConnectionState } from "../realtime/tripConnection";
import type { PasteRow } from "../tripMap/pasteReview";
import { addState } from "./addState";

function row(fields: Partial<PasteRow> = {}): PasteRow {
  return {
    key: "1:0",
    candidate: {
      kind: "NAME",
      line: "자갈치시장",
      name: "자갈치시장",
      url: null,
      kakaoPlaceId: null,
      status: null,
      title: null,
      description: null,
      imageUrl: null,
    },
    query: "자갈치시장",
    searched: "자갈치시장",
    find: { type: "found", places: [place("1")] },
    chosen: place("1"),
    byName: false,
    spot: null,
    include: true,
    category: "other",
    result: null,
    ...fields,
  };
}

function state(
  fields: Partial<ConnectionState> = {},
  rest: Partial<Parameters<typeof addState>[0]> = {},
) {
  return addState({
    row: row(),
    connection: {
      status: "synced",
      readOnly: false,
      localLoaded: true,
      ...fields,
    },
    result: null,
    delivered: false,
    hasUnsent: false,
    pinIds: new Set<string>(),
    deleted: false,
    alreadyPinned: false,
    opensToEdit: true,
    ...rest,
  });
}

const created: CandidateResult = { status: "created", pinId: "pin" };

describe("addState", () => {
  it("문서를 맞추고 장소를 골랐으면 넣을 수 있다", () => {
    expect(state()).toEqual({ kind: "ready" });
  });

  it.each([
    ["connecting", "connecting"],
    ["connected", "connecting"],
    ["disconnected", "disconnected"],
    ["unavailable", "disconnected"],
  ] as const)("%s면 장소를 골랐어도 넣을 수 없다", (status, reason) => {
    expect(state({ status })).toEqual({ kind: "wait", reason });
  });

  it("맞추기 전에는 이미 있다고도 말하지 않는다", () => {
    expect(state({ status: "connected" }, { alreadyPinned: true }).kind).toBe(
      "wait",
    );
  });

  it("보기 연결이면 넣을 수 없다", () => {
    expect(state({ readOnly: true })).toEqual({
      kind: "wait",
      reason: "readOnly",
    });
  });

  it("장소를 고르지 않았으면 기다린다", () => {
    const wait = { kind: "wait", reason: "place" };
    expect(state({}, { row: row({ chosen: null }) })).toEqual(wait);
    expect(state({}, { row: null })).toEqual(wait);
  });

  it("같은 장소가 있으면 이미 있다고 알린다", () => {
    expect(state({}, { alreadyPinned: true })).toEqual({ kind: "exists" });
    expect(state({}, { result: { status: "exists", pinId: "pin" } })).toEqual({
      kind: "exists",
    });
  });

  /** 넣었고 그 핀이 이 연결의 문서에 있다 */
  const added = { result: created, pinIds: new Set(["pin"]) };

  it("넣은 뒤에는 서버가 받아야 끝난다", () => {
    // 내가 넣은 핀이 문서에 보여도 "이미 있어요"가 아니다.
    expect(
      state({}, { ...added, hasUnsent: true, alreadyPinned: true }),
    ).toEqual({ kind: "sending" });
    expect(state({}, { ...added, alreadyPinned: true })).toEqual({
      kind: "done",
    });
  });

  it("넣은 뒤 끊기면 이 기기에 남았는지 알린다", () => {
    const rest = { ...added, hasUnsent: true };
    expect(state({ status: "disconnected" }, rest)).toEqual({
      kind: "offline",
      savedHere: true,
    });
    expect(state({ status: "unavailable", localLoaded: false }, rest)).toEqual({
      kind: "offline",
      savedHere: false,
    });
  });

  it("여행 화면이 보기 권한으로 열리면 이 기기에 남았다고 하지 않는다", () => {
    expect(
      state(
        { status: "disconnected" },
        { ...added, hasUnsent: true, opensToEdit: false },
      ),
    ).toEqual({ kind: "offline", savedHere: false });
  });

  it("서버가 받은 것을 한 번 봤으면 다시 연결하는 중에도 넣은 것이다", () => {
    for (const status of [
      "connected",
      "disconnected",
      "unavailable",
    ] as const) {
      expect(
        state({ status }, { ...added, delivered: true, hasUnsent: true }),
      ).toEqual({ kind: "done" });
    }
  });

  it("새로 연 문서에 넣은 핀이 없으면 넣었다고 하지 않고 다시 누르게 한다", () => {
    const lost = { result: created, pinIds: new Set<string>() };
    expect(state({ status: "connected" }, lost)).toEqual({ kind: "sending" });
    expect(state({ status: "disconnected" }, lost)).toEqual({
      kind: "offline",
      savedHere: false,
    });
    expect(state({}, lost)).toEqual({ kind: "ready" });
    // 저장본을 다 읽지 않았거나 보낼 것이 있으면 옛 핀이 늦게 실릴 수 있다.
    expect(state({ localLoaded: false }, lost)).toEqual({ kind: "sending" });
    expect(state({}, { ...lost, hasUnsent: true })).toEqual({
      kind: "sending",
    });
  });

  it("넣은 핀을 남이 지웠으면 다시 넣게 하지 않는다", () => {
    expect(
      state({}, { result: created, pinIds: new Set<string>(), deleted: true }),
    ).toEqual({ kind: "done" });
  });
});
