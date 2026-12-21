// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { pageFragment, seedPage } from "../collab/pinPage";
import type { Category, DroppedPin } from "../collab/pins";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import type { PageConnectionHandle } from "../realtime/usePageConnection";
import { PinPage } from "./PinPage";

// 연결은 바꿔 끼우고, 편집기를 언제 띄우는지와 보기 권한을 본다(결정 0028).

const handle: { current: PageConnectionHandle } = {
  current: { state: state(), connection: null },
};

vi.mock("../realtime/usePageConnection", () => ({
  usePageConnection: () => handle.current,
}));

function state(over: Partial<ConnectionState> = {}): ConnectionState {
  return { status: "connecting", readOnly: false, localLoaded: false, ...over };
}

function fakeConnection(doc: Y.Doc): TripConnection {
  return {
    doc,
    awareness: null,
    getState: () => handle.current.state,
    subscribe: () => () => undefined,
    reconnect: () => undefined,
    destroy: () => undefined,
  };
}

const pin: DroppedPin = {
  id: "0b8f6a52-3f4e-4c1a-9d2e-1f2a3b4c5d6e",
  kind: "dropped",
  position: null,
  category: "other",
  createdBy: null,
  createdAt: null,
};

function page(canEdit = true, category: Category = "other") {
  return (
    <PinPage
      tripId="t-1"
      documentName={`page:t-1:${pin.id}`}
      token="jwt"
      pin={{ ...pin, category }}
      label="광안리"
      place={null}
      located="missing"
      canEdit={canEdit}
      me={null}
      findAddress={() => Promise.reject(new Error("쓰지 않는다"))}
      onBack={() => undefined}
      onClose={() => undefined}
    />
  );
}

function renderPage(canEdit = true, category?: Category) {
  return render(page(canEdit, category));
}

/** 서버와 맞춘 빈 페이지 */
function blankPage(over: Partial<ConnectionState> = {}) {
  const doc = new Y.Doc();
  seedPage(doc);
  handle.current = {
    state: state({ status: "synced", localLoaded: true, ...over }),
    connection: fakeConnection(doc),
  };
  return doc;
}

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 0)));

function templates() {
  return screen.queryByRole("group", { name: "틀을 골라 시작할 수 있어요." });
}

/** 남이 첫 줄에 쓴다 */
function writeFirstLine(doc: Y.Doc, text: string) {
  const group = pageFragment(doc).get(0) as Y.XmlElement;
  const container = group.get(0) as Y.XmlElement;
  (container.get(0) as Y.XmlElement).insert(0, [new Y.XmlText(text)]);
}

function editable() {
  return document.querySelector("[contenteditable]");
}

afterEach(() => {
  cleanup();
  handle.current = { state: state(), connection: null };
});

describe("PinPage", () => {
  it("이 기기 저장본이 비어 있으면 서버와 맞출 때까지 편집기를 띄우지 않는다", async () => {
    const doc = new Y.Doc();
    seedPage(doc);
    handle.current = {
      state: state({ status: "disconnected", localLoaded: true }),
      connection: fakeConnection(doc),
    };
    const view = renderPage();
    expect(editable()).toBeNull();
    expect(screen.getByText("페이지를 불러오는 중이에요.")).toBeTruthy();
    expect(screen.queryByText(/이 기기에 저장된 내용/)).toBeNull();

    handle.current = {
      ...handle.current,
      state: state({ status: "synced", localLoaded: true }),
    };
    view.rerender(page());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(editable()?.getAttribute("contenteditable")).toBe("true");
  });

  it("이 기기 저장본에 내용이 있으면 끊긴 채로도 띄운다", async () => {
    const saved = new Y.Doc();
    seedPage(saved);
    const group = pageFragment(saved).get(0) as Y.XmlElement;
    const container = group.get(0) as Y.XmlElement;
    (container.get(0) as Y.XmlElement).insert(0, [new Y.XmlText("메모")]);
    handle.current = {
      state: state({ status: "disconnected", localLoaded: true }),
      connection: fakeConnection(saved),
    };
    renderPage();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(editable()?.textContent).toContain("메모");
    expect(
      screen.getByText(/이 기기에 저장된 내용은 그대로 있어요/),
    ).toBeTruthy();
  });

  it("보기 권한이면 읽기 전용으로 띄운다", async () => {
    const doc = new Y.Doc();
    seedPage(doc);
    handle.current = {
      state: state({ status: "synced", readOnly: true }),
      connection: fakeConnection(doc),
    };
    renderPage(false);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(editable()?.getAttribute("contenteditable")).toBe("false");
  });

  it("빈 페이지면 카테고리에 맞는 틀을 먼저 보이고, 누르면 틀이 들어가고 단추가 사라진다", async () => {
    blankPage();
    renderPage(true, "transport");
    await settle();
    const group = templates();
    if (!group) throw new Error("빈 페이지에는 틀 고르기가 있다");
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual([
      "교통",
      "숙소",
      "맛집·카페",
      "관광·기타",
    ]);

    fireEvent.click(within(group).getByRole("button", { name: "교통" }));
    await settle();
    expect(templates()).toBeNull();
    expect(editable()?.textContent).toContain("타는 곳: ");
    expect(document.activeElement).toBe(editable());
  });

  it("남이 글을 쓰면 틀 고르기가 사라지고, 글이 없어지면 다시 보인다", async () => {
    const doc = blankPage();
    renderPage();
    await settle();
    expect(templates()).not.toBeNull();

    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    writeFirstLine(other, "메모");
    act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(other), "remote"));
    expect(templates()).toBeNull();

    const container = (pageFragment(other).get(0) as Y.XmlElement).get(
      0,
    ) as Y.XmlElement;
    (container.get(0) as Y.XmlElement).delete(0, 1);
    act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(other), "remote"));
    expect(templates()).not.toBeNull();
  });

  it("글이 있는 페이지를 열 때는 잠깐이라도 틀 고르기를 보이지 않는다", () => {
    const doc = blankPage();
    writeFirstLine(doc, "메모");
    renderPage();
    expect(templates()).toBeNull();
  });

  it("보기 권한이거나 서버와 맞추기 전이면 틀 고르기를 보이지 않는다", async () => {
    blankPage({ readOnly: true });
    const view = renderPage(false);
    await settle();
    expect(editable()).not.toBeNull();
    expect(templates()).toBeNull();

    // 편집 권한이어도 한 번 띄운 뒤 끊기면 다시 맞출 때까지 감춘다.
    cleanup();
    blankPage();
    const edit = renderPage();
    await settle();
    expect(templates()).not.toBeNull();
    for (const status of [
      "disconnected",
      "connected",
      "unavailable",
    ] as const) {
      handle.current = { ...handle.current, state: state({ status }) };
      edit.rerender(page());
      expect(editable(), status).not.toBeNull();
      expect(templates(), status).toBeNull();
    }
    view.unmount();
  });
});
