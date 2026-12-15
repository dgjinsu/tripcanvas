// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { pageFragment, seedPage } from "../collab/pinPage";
import type { DroppedPin } from "../collab/pins";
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

function page(canEdit = true) {
  return (
    <PinPage
      tripId="t-1"
      documentName={`page:t-1:${pin.id}`}
      token="jwt"
      pin={pin}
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

function renderPage(canEdit = true) {
  return render(page(canEdit));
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
});
