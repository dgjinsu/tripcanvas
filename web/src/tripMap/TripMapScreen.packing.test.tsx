// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Participant, Trip } from "../api/endpoints";
import {
  addPackingItem,
  deletePackingItem,
  EACH,
  readPacking,
  renamePackingItem,
  setPacked,
  setPackingAssignee,
} from "../collab/packing";
import { createDroppedPin, readPins } from "../collab/pins";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 준비물 목록(결정 0060)을 여행 화면에서 쓰는 흐름. 동시 편집은 collab/packing.test.ts가 본다.

const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "부산",
};
const participants: Participant[] = [
  { id: "p-owner", nickname: "진수", color: "#2563EB", owner: true },
  { id: "p-minji", nickname: "민지", color: "#DB2777", owner: false },
];
const PEER = Symbol("peer");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup({
  doc = new Y.Doc(),
  role = "EDIT",
  mobile = false,
  status = "synced",
  onUnknown = vi.fn(() => Promise.resolve()),
}: {
  doc?: Y.Doc;
  role?: "EDIT" | "VIEW";
  mobile?: boolean;
  status?: ConnectionState["status"];
  onUnknown?: () => Promise<void>;
} = {}) {
  vi.stubGlobal("fetch", fakeFetch({}).fetch);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: mobile && query === MOBILE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const state: ConnectionState = {
    status,
    readOnly: role === "VIEW",
    localLoaded: false,
  };
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => state,
    reconnect: vi.fn(),
    subscribe: () => () => undefined,
    destroy: () => undefined,
  };
  render(
    <MemoryRouter>
      <TripMapScreen
        trip={trip}
        participants={participants}
        meId="p-minji"
        token="token-a"
        readOnly={role === "VIEW"}
        connection={connection}
        state={state}
        owner={null}
        onUnknownParticipant={onUnknown}
        loadMap={fakeMapLoader()}
      />
    </MemoryRouter>,
  );
  return { doc, user: userEvent.setup(), onUnknown };
}

const add = (doc: Y.Doc, id: string, each = false) =>
  addPackingItem(doc, { text: id, each }, { origin: PEER, newId: () => id });
const openButton = () => screen.getByRole("button", { name: "준비물" });
const panel = () => screen.getByRole("group", { name: "준비물 목록" });
const group = (name: string) =>
  within(panel()).getByRole("region", { name: name });

describe("준비물 패널", () => {
  it("비었으면 자주 챙기는 것을 눌러 바로 넣는다. 넣은 것은 빠지고 초점은 옆으로 간다", async () => {
    const { doc, user } = setup();
    await user.click(openButton());
    const ideas = () =>
      within(panel()).getByRole("group", { name: "자주 챙기는 것" });
    const idea = (name: string) =>
      within(ideas()).queryByRole("button", { name: `${name} 넣기` });
    await user.click(idea("우산")!);
    expect(idea("우산")).toBeNull();
    expect(document.activeElement).toBe(idea("멀티탭"));
    await user.click(
      within(panel()).getByRole("button", { name: "각자", pressed: false }),
    );
    await user.click(idea("신분증")!);
    expect(
      readPacking(doc).map(({ text, assignee }) => [text, assignee]),
    ).toEqual([
      ["우산", null],
      ["신분증", EACH],
    ]);
  });

  it("이미 쓰던 목록이나 보기 권한이면 자주 챙기는 것을 권하지 않는다", async () => {
    const doc = new Y.Doc();
    add(doc, "버너");
    const { user } = setup({ doc });
    await user.click(openButton());
    expect(
      within(panel()).queryByRole("group", { name: "자주 챙기는 것" }),
    ).toBeNull();
    cleanup();
    const viewer = setup({ role: "VIEW" });
    await viewer.user.click(openButton());
    expect(
      within(panel()).queryByRole("group", { name: "자주 챙기는 것" }),
    ).toBeNull();
  });

  it("이어서 여러 개를 넣고, 종류와 초점을 지킨다", async () => {
    const { doc, user } = setup();
    await user.click(openButton());
    const input = within(panel()).getByRole("textbox", { name: "준비물" });
    await user.type(input, "버너{Enter}");
    await user.click(within(panel()).getByRole("button", { name: "각자" }));
    await user.type(input, "여권{Enter}세면도구{Enter}  {Enter}");
    expect(document.activeElement).toBe(input);
    expect(readPacking(doc).map((i) => [i.text, i.assignee])).toEqual([
      ["버너", null],
      ["여권", EACH],
      ["세면도구", EACH],
    ]);
    expect(within(group("내가 챙길 것")).getAllByRole("listitem")).toHaveLength(
      2,
    );
    expect(
      within(panel()).getByText("내가 챙길 것이 2개 남았어요"),
    ).toBeTruthy();
  });

  it("각자 챙길 것은 내 체크만 바꾸고, 남의 체크가 바로 보인다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "여권", true));
    await user.click(openButton());
    await user.click(screen.getByRole("checkbox", { name: "여권 챙겼어요" }));
    expect(readPacking(doc)[0]?.packedBy).toEqual(["p-minji"]);
    expect(screen.getByText("2명 중 1명 · 아직: 진수")).toBeTruthy();
    act(
      () =>
        void setPacked(doc, "여권", true, {
          participantId: "p-owner",
          origin: PEER,
        }),
    );
    expect(screen.getByText("2명 모두 챙겼어요")).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "여권 챙겼어요" }));
    expect(readPacking(doc)[0]?.packedBy).toEqual(["p-owner"]);
  });

  it("맡은 사람을 바꾸면 묶음이 바뀌고 초점이 그 줄에 남는다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "버너"));
    await user.click(openButton());
    const select = () =>
      screen.getByRole<HTMLSelectElement>("combobox", {
        name: "버너 맡은 사람",
      });
    await user.selectOptions(select(), "민지 (나)");
    expect(within(group("내가 챙길 것")).getByText("버너")).toBeTruthy();
    expect(document.activeElement).toBe(select());
    await user.selectOptions(select(), "정하지 않음");
    expect(readPacking(doc)[0]?.assignee).toBeNull();
  });

  it("글을 눌러 고친다. Esc는 고치기만 그만두고, 남이 바꿔도 초안을 지킨다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "버너"));
    await user.click(openButton());
    const edit = () => screen.getByRole("button", { name: "버너 고치기" });
    await user.click(edit());
    const field = () => screen.getByRole("textbox", { name: "준비물 이름" });
    expect(document.activeElement).toBe(field());
    await user.type(field(), " 2개{Escape}");
    expect(readPacking(doc)[0]?.text).toBe("버너");
    expect(document.activeElement).toBe(edit());

    await user.click(edit());
    await user.type(field(), " 2개");
    act(() => void setPackingAssignee(doc, "버너", "p-owner", PEER));
    expect(within(group("다른 사람이 챙길 것")).getByRole("textbox")).toBe(
      field(),
    );
    expect(document.activeElement).toBe(field());
    await user.keyboard("{Enter}");
    expect(readPacking(doc)[0]?.text).toBe("버너 2개");
  });

  it("지우면 되돌리기가 나오고, 눌러서 그 준비물만 되살린다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "버너"));
    await user.click(openButton());
    await user.click(screen.getByRole("button", { name: "버너 고치기" }));
    await user.click(screen.getByRole("button", { name: "지우기" }));
    expect(readPacking(doc)).toEqual([]);
    const undo = within(panel()).getByRole("button", { name: "되돌리기" });
    expect(document.activeElement).toBe(undo);
    await user.click(undo);
    expect(readPacking(doc)).toHaveLength(1);
    expect(
      within(panel()).queryByRole("button", { name: "되돌리기" }),
    ).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("combobox", { name: "버너 맡은 사람" }),
    );
  });

  it("지운 뒤 다른 것을 바꾸면 되돌리기를 치운다. 남의 변경에는 남긴다", async () => {
    const { doc, user } = setup();
    act(() => {
      add(doc, "버너");
      add(doc, "컵");
    });
    await user.click(openButton());
    await user.click(screen.getByRole("button", { name: "버너 고치기" }));
    await user.click(screen.getByRole("button", { name: "지우기" }));
    // 남의 변경은 다른 문서에서 만들어 합친다. 이 문서에 바로 쓰면 이 기기의 변경이다.
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
    add(peer, "접시");
    act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer)));
    expect(
      within(panel()).getByRole("button", { name: "되돌리기" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "컵 챙겼어요" }));
    expect(
      within(panel()).queryByRole("button", { name: "되돌리기" }),
    ).toBeNull();
  });

  it("지운 것이 남의 변경으로 돌아왔다가 다시 지워져도, 되돌리기가 앞의 동작을 되돌리지 않는다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "버너"));
    await user.click(openButton());
    // 앞의 동작. 이것이 되돌려지면 안 된다.
    await user.type(
      within(panel()).getByRole("textbox", { name: "준비물" }),
      "컵{Enter}",
    );
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
    await user.click(screen.getByRole("button", { name: "버너 고치기" }));
    await user.click(screen.getByRole("button", { name: "지우기" }));
    renamePackingItem(peer, "버너", "버너 2개", PEER);
    deletePackingItem(peer, "버너", PEER);

    // 한꺼번에 오면 준비물이 다시 나타나지 않아 단추가 남는다. 눌러도 앞의 동작은 그대로다.
    act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer)));
    const undo = within(panel()).queryByRole("button", { name: "되돌리기" });
    if (undo) {
      await user.click(undo);
    }
    expect(readPacking(doc).map((i) => i.text)).toContain("컵");
    expect(
      within(panel()).queryByRole("button", { name: "되돌리기" }),
    ).toBeNull();
  });

  it("지운 준비물이 남의 글로 되살아나면 되돌리기를 치운다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "버너"));
    const peer = new Y.Doc();
    // 글을 바꾼 쪽이 남게 한다.
    peer.clientID = 4_000_000_000;
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
    await user.click(openButton());
    await user.click(screen.getByRole("button", { name: "버너 고치기" }));
    await user.click(screen.getByRole("button", { name: "지우기" }));
    renamePackingItem(peer, "버너", "버너 2개", PEER);
    act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer)));
    expect(
      screen.getByRole("button", { name: "버너 2개 고치기" }),
    ).toBeTruthy();
    deletePackingItem(peer, "버너", PEER);
    act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer)));
    expect(readPacking(doc)).toEqual([]);
    expect(
      within(panel()).queryByRole("button", { name: "되돌리기" }),
    ).toBeNull();
  });

  it("고치지 않고 저장하면 그사이 남이 고친 글을 지킨다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "버너"));
    await user.click(openButton());
    await user.click(screen.getByRole("button", { name: "버너 고치기" }));
    act(() => void renamePackingItem(doc, "버너", "버너 2개", PEER));
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(readPacking(doc)[0]?.text).toBe("버너 2개");
  });

  it("남이 지운 준비물에는 되돌리기를 띄우지 않는다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "버너"));
    await user.click(openButton());
    act(() => void deletePackingItem(doc, "버너", PEER));
    expect(screen.getByText(/아직 준비물이 없어요/)).toBeTruthy();
    expect(
      within(panel()).queryByRole("button", { name: "되돌리기" }),
    ).toBeNull();
  });

  it("보기 권한이면 보기만 한다", async () => {
    const doc = new Y.Doc();
    add(doc, "여권", true);
    const { user } = setup({ doc, role: "VIEW" });
    await user.click(openButton());
    const box = screen.getByRole<HTMLInputElement>("checkbox", {
      name: "여권 챙겼어요",
    });
    expect(box.disabled).toBe(true);
    expect(within(panel()).queryByRole("textbox")).toBeNull();
    expect(within(panel()).queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: "여권 고치기" })).toBeNull();
    expect(screen.getByText(/보기 전용이라 체크할 수 없어요/)).toBeTruthy();
  });

  it("문서를 받기 전에는 비었다고 하지 않는다", async () => {
    const { user } = setup({ status: "connecting" });
    await user.click(openButton());
    expect(screen.getByText("준비물을 불러오는 중이에요.")).toBeTruthy();
  });

  it("목록에 없는 사람이 맡으면 참여자를 다시 받는다", () => {
    const { doc, onUnknown } = setup();
    act(() => {
      add(doc, "버너");
      setPackingAssignee(doc, "버너", "p-new", PEER);
    });
    expect(onUnknown).toHaveBeenCalledTimes(1);
  });

  it("휴대폰에서는 단추가 맨 앞이고 화면 가득 연다. 핀은 그대로다", async () => {
    const doc = new Y.Doc();
    createDroppedPin(
      doc,
      { position: { lat: 35.1, lng: 129 } },
      { participantId: "p-owner", origin: PEER },
    );
    const { user } = setup({ doc, mobile: true });
    const toolbar = screen.getByRole("toolbar", { name: "편집" });
    expect(within(toolbar).getAllByRole("button")[0]).toBe(openButton());
    await user.click(openButton());
    expect(
      document.querySelector<HTMLElement>(".trip-screen")?.dataset.layer,
    ).toBe("screen");
    await user.click(within(panel()).getByRole("button", { name: "닫기" }));
    expect(
      document.querySelector<HTMLElement>(".trip-screen")?.dataset.layer,
    ).toBe("sheet");
    expect(readPins(doc)).toHaveLength(1);
  });
});
