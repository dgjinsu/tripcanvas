// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { CommentNotice, Participant, Trip } from "../api/endpoints";
import { addComment, readComments } from "../collab/comments";
import { mentionToken } from "../collab/mentions";
import { createDroppedPin } from "../collab/pins";
import { createDemoServices } from "../demo/demoServices";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { TripMapScreen } from "./TripMapScreen";
import type { PushApi, TripServices } from "./tripServices";

// 댓글 알림(결정 0092). 나는 민지(p-minji)이고 진수(p-owner)가 장소를 넣었다.

const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "busan",
};
const participants: Participant[] = [
  { id: "p-owner", nickname: "진수", color: "#2563EB", owner: true },
  { id: "p-minji", nickname: "민지", color: "#DB2777", owner: false },
  { id: "p-seo", nickname: "서연", color: "#047857", owner: false },
];
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const connected: ConnectionState = { ...synced, status: "connected" };
const REMOTE = Symbol("remote");

Element.prototype.scrollIntoView = vi.fn();

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function docWithPin(name: string) {
  const doc = new Y.Doc();
  const pinId = createDroppedPin(
    doc,
    { position: { lat: 35.1, lng: 129 }, name },
    { participantId: "p-owner", origin: REMOTE, now: () => 1 },
  );
  return { doc, pinId };
}

function pushApi() {
  return {
    key: vi.fn(() => Promise.resolve<string | null>(null)),
    save: vi.fn(() => Promise.resolve()),
    notify: vi.fn((notice: CommentNotice) => {
      void notice;
      return Promise.resolve();
    }),
  } satisfies PushApi;
}

interface ShowOptions {
  state?: ConnectionState;
  push?: PushApi | null;
  openPinId?: string | null;
  onOpenPinDone?: () => void;
}

async function show(
  doc: Y.Doc,
  {
    state = synced,
    push = pushApi(),
    openPinId = null,
    onOpenPinDone = vi.fn(),
  }: ShowOptions = {},
) {
  vi.stubGlobal("fetch", fakeFetch({}).fetch);
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => state,
    subscribe: () => () => undefined,
    reconnect: () => undefined,
    destroy: () => undefined,
  };
  const services: TripServices = { ...createDemoServices(), push };
  const loader = fakeMapLoader();
  const props = {
    trip,
    participants,
    meId: "p-minji",
    token: "token-a",
    readOnly: false,
    connection,
    owner: null,
    loadMap: loader,
    services,
    onOpenPinDone,
  };
  const view = render(
    <MemoryRouter>
      <TripMapScreen {...props} state={state} openPinId={openPinId} />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  const rerender = (next: {
    state?: ConnectionState;
    openPinId?: string | null;
  }) =>
    view.rerender(
      <MemoryRouter>
        <TripMapScreen
          {...props}
          state={next.state ?? state}
          openPinId={next.openPinId ?? openPinId}
        />
      </MemoryRouter>,
    );
  return { onOpenPinDone, rerender };
}

const card = () => within(screen.getByRole("group", { name: "핀 카드" }));

async function openCard(name: string) {
  await userEvent.click(screen.getByRole("tab", { name: /후보/ }));
  const list = screen.getByRole("list", { name: "후보 목록" });
  const row = within(list)
    .getAllByRole("button")
    .find(
      (b) =>
        b.classList.contains("pin-row-main") && b.textContent?.includes(name),
    );
  if (!row) {
    throw new Error(`${name} 줄이 없다`);
  }
  await userEvent.click(row);
}

describe("댓글 알림 부탁", () => {
  it("댓글을 쓰면 문서에서 계산한 받는 사람과 문서에 쓴 글로 부탁한다", async () => {
    const { doc, pinId } = docWithPin("광안리 해변");
    const push = pushApi();
    await show(doc, { push });
    await openCard("광안리 해변");

    await userEvent.type(
      card().getByLabelText("댓글 쓰기"),
      "밤에 다시 오자{Enter}",
    );

    const [comment] = readComments(doc).get(pinId) ?? [];
    expect(push.notify).toHaveBeenCalledExactlyOnceWith({
      pinId,
      commentId: comment?.id,
      place: "광안리 해변",
      text: "밤에 다시 오자",
      mentions: [],
      followers: ["p-owner"],
    });
  });

  it("부른 사람은 나를 불렀어요로 따로 담는다", async () => {
    const { doc, pinId } = docWithPin("광안리 해변");
    const push = pushApi();
    await show(doc, { push });
    await openCard("광안리 해변");

    await userEvent.type(card().getByLabelText("댓글 쓰기"), "@서");
    await userEvent.click(await screen.findByRole("option", { name: /서연/ }));
    await userEvent.type(
      card().getByLabelText("댓글 쓰기"),
      "같이 갈래?{Enter}",
    );

    expect(push.notify).toHaveBeenCalledOnce();
    expect(push.notify.mock.calls[0]?.[0]).toMatchObject({
      pinId,
      text: `${mentionToken("p-seo")} 같이 갈래?`,
      mentions: ["p-seo"],
      followers: ["p-owner"],
    });
  });

  it("서버와 맞추지 않은 동안 쓴 댓글은 부탁하지 않는다", async () => {
    const { doc, pinId } = docWithPin("광안리 해변");
    const push = pushApi();
    await show(doc, { state: connected, push });
    await openCard("광안리 해변");

    await userEvent.type(
      card().getByLabelText("댓글 쓰기"),
      "여기 어때{Enter}",
    );

    expect(readComments(doc).get(pinId)).toHaveLength(1);
    expect(push.notify).not.toHaveBeenCalled();
  });

  it("받을 사람이 없으면 부탁하지 않는다. 부탁이 실패해도 댓글은 그대로다", async () => {
    const doc = new Y.Doc();
    const pinId = createDroppedPin(
      doc,
      { position: { lat: 35.1, lng: 129 }, name: "내 장소" },
      { participantId: "p-minji", origin: REMOTE, now: () => 1 },
    );
    const push = pushApi();
    push.notify.mockRejectedValue(new Error("서버 꺼짐"));
    await show(doc, { push });
    await openCard("내 장소");

    await userEvent.type(card().getByLabelText("댓글 쓰기"), "메모{Enter}");
    expect(push.notify).not.toHaveBeenCalled();

    addComment(doc, pinId, "좋아", { participantId: "p-owner" });
    await userEvent.type(card().getByLabelText("댓글 쓰기"), "그래{Enter}");
    expect(push.notify).toHaveBeenCalledOnce();
    expect(
      readComments(doc)
        .get(pinId)
        ?.map((c) => c.text),
    ).toEqual(["메모", "좋아", "그래"]);
  });
});

describe("알림으로 장소 열기", () => {
  it("서버와 맞춘 뒤 그 장소의 카드를 열고 주소를 지우게 한다", async () => {
    const { doc, pinId } = docWithPin("광안리 해변");
    const { onOpenPinDone, rerender } = await show(doc, {
      state: connected,
      openPinId: pinId,
    });
    expect(screen.queryByRole("group", { name: "핀 카드" })).toBeNull();
    expect(onOpenPinDone).not.toHaveBeenCalled();

    rerender({ state: synced });

    await waitFor(() => expect(card().getByText("댓글 0")).toBeTruthy());
    expect(onOpenPinDone).toHaveBeenCalledOnce();
  });

  it("끊긴 동안 연 장소가 문서에 아직 없으면 지우지 않고 다시 맞출 때까지 기다린다", async () => {
    const { doc } = docWithPin("광안리 해변");
    const { onOpenPinDone, rerender } = await show(doc);
    const disconnected: ConnectionState = { ...synced, status: "disconnected" };

    rerender({ state: disconnected, openPinId: "pin-late" });
    await act(() => Promise.resolve());
    expect(onOpenPinDone).not.toHaveBeenCalled();

    // 다시 맞추며 남이 넣은 장소가 들어온다.
    act(() => {
      createDroppedPin(
        doc,
        { position: { lat: 35.2, lng: 129.1 }, name: "해운대 시장" },
        {
          participantId: "p-minji",
          origin: REMOTE,
          now: () => 2,
          newId: () => "pin-late",
        },
      );
    });
    rerender({ state: synced, openPinId: "pin-late" });

    await waitFor(() => expect(onOpenPinDone).toHaveBeenCalledOnce());
    expect(card().getByText("댓글 0")).toBeTruthy();
  });

  it("지운 장소면 카드를 열지 않고 주소만 지우게 한다", async () => {
    const { doc } = docWithPin("광안리 해변");
    const { onOpenPinDone } = await show(doc, { openPinId: "gone" });

    await waitFor(() => expect(onOpenPinDone).toHaveBeenCalledOnce());
    expect(screen.queryByRole("group", { name: "핀 카드" })).toBeNull();
  });
});

describe("이 기기 알림", () => {
  const bell = () => screen.getByRole("button", { name: /^새 소식/ });

  it("새 소식 패널 아래에 있다. 이 브라우저가 받지 못하면 알린다", async () => {
    const { doc } = docWithPin("광안리 해변");
    await show(doc);

    await userEvent.click(bell());

    const section = within(
      screen.getByRole("region", { name: "이 기기 알림" }),
    );
    expect(section.getByText("이 브라우저는 알림을 받지 못해요.")).toBeTruthy();
  });

  it("알림을 쓸 수 없는 여행(견본)에는 없다", async () => {
    const { doc } = docWithPin("광안리 해변");
    await show(doc, { push: null });

    await userEvent.click(bell());

    expect(screen.getByRole("group", { name: "새 소식" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "이 기기 알림" })).toBeNull();
  });
});
