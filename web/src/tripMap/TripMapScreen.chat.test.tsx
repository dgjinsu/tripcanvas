// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import type { Participant, Trip } from "../api/endpoints";
import { createDroppedPin } from "../collab/pins";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { fakeMapLoader } from "../test/fakeMapView";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 커서 채팅(결정 0056)을 화면에서 본다. 시간과 글 다듬기는 presence/의 테스트가 본다.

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
];
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const groups: Awareness[][] = [];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const group of groups.splice(0)) {
    destroyAwareness(...group);
  }
});

/** 나는 민지다. 진수의 기기가 내 접속 상태를 본다 */
async function setup({
  role = "EDIT",
  phone = false,
}: { role?: "EDIT" | "VIEW"; phone?: boolean } = {}) {
  if (phone) {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === MOBILE_QUERY,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }
  vi.stubGlobal("fetch", () =>
    Promise.resolve(Response.json({ places: [], isEnd: true })),
  );
  const doc = new Y.Doc();
  createDroppedPin(
    doc,
    { position: { lat: 37.5665, lng: 126.978 }, name: "시청" },
    { participantId: "p-owner", origin: "remote" },
  );
  const group = createAwarenessGroup(2);
  groups.push(group);
  const [mine, jinsu] = group as [Awareness, Awareness];
  const connection: TripConnection = {
    doc,
    awareness: mine,
    getState: () => synced,
    subscribe: () => () => undefined,
    reconnect: () => undefined,
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  const screenFor = (state: ConnectionState) => (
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
        loadMap={loader}
      />
    </MemoryRouter>
  );
  const view = render(screenFor(synced));
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  const map = loader.created()!;
  return {
    doc,
    /** 진수에게 보이는 내 글 */
    seen: (): unknown => jinsu.getStates().get(mine.clientID)?.chat ?? null,
    hover: () =>
      fireEvent.pointerMove(map.container, { clientX: 300, clientY: 200 }),
    connect: (status: ConnectionState["status"]) =>
      view.rerender(screenFor({ ...synced, status })),
  };
}

const box = () =>
  screen.queryByRole<HTMLInputElement>("textbox", {
    name: "커서 옆에 글 쓰기",
  });
const slash = (target: Element | Window = window) =>
  fireEvent.keyDown(target, { key: "/", code: "Slash" });
const note = () =>
  screen.queryByRole("status", { name: "커서 채팅" })?.textContent ?? null;

describe("커서 채팅", () => {
  it("/를 누르면 커서 옆에 입력칸이 뜨고, 치는 글이 남에게 간다. 문서는 그대로다", async () => {
    const { doc, seen, hover } = await setup();
    const before = Y.encodeStateVector(doc);
    hover();
    // fireEvent는 preventDefault를 불렀으면 false다. /가 입력칸에 들어가지 않는다.
    expect(slash()).toBe(false);
    expect(document.activeElement).toBe(box());
    await userEvent.keyboard("여기 어때?");
    await waitFor(() => expect(seen()).toBe("여기 어때?"));
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });

  it("Esc는 글만 지운다. 열어 둔 카드는 그대로다", async () => {
    const { seen, hover } = await setup();
    await userEvent.click(screen.getByRole("tab", { name: /^후보/ }));
    // 줄 버튼 뒤에 투표 버튼("시청에 투표")이 있다.
    const [row] = within(
      screen.getByRole("list", { name: "후보 목록" }),
    ).getAllByRole("button", { name: /^시청/ });
    await userEvent.click(row!);
    const card = () => screen.queryByRole("region", { name: "시청" });
    expect(card()).toBeTruthy();
    hover();
    slash(document.body);
    await userEvent.keyboard("안녕");
    await waitFor(() => expect(seen()).toBe("안녕"));
    fireEvent.keyDown(box()!, { key: "Escape", code: "Escape" });
    expect(box()).toBeNull();
    await waitFor(() => expect(seen()).toBeNull());
    expect(card()).toBeTruthy();
  });

  it("Enter나 다른 곳 누르기는 입력칸만 닫고 글은 남긴다", async () => {
    const { seen, hover } = await setup();
    hover();
    slash();
    await userEvent.keyboard("하나{Enter}");
    expect(box()).toBeNull();
    await waitFor(() => expect(seen()).toBe("하나"));

    slash();
    await userEvent.keyboard("둘");
    fireEvent.pointerDown(document.body);
    expect(box()).toBeNull();
    await waitFor(() => expect(seen()).toBe("둘"));
  });

  it("한글을 조합하는 중의 Enter는 조합이 끝난 뒤에 닫는다", async () => {
    const { seen, hover } = await setup();
    hover();
    slash();
    fireEvent.compositionStart(box()!);
    fireEvent.change(box()!, { target: { value: "안녕" } });
    fireEvent.keyDown(box()!, {
      key: "Process",
      code: "Enter",
      isComposing: true,
    });
    expect(box()).toBeTruthy();
    fireEvent.compositionEnd(box()!);
    await waitFor(() => expect(box()).toBeNull());
    expect(seen()).toBe("안녕");
  });

  it("조합 중의 Esc가 한 번 더 와도 카드 닫기로 새지 않는다", async () => {
    const { hover } = await setup();
    const onWindow = vi.fn();
    window.addEventListener("keydown", onWindow);
    hover();
    slash();
    onWindow.mockClear();
    fireEvent.compositionStart(box()!);
    fireEvent.keyDown(box()!, {
      key: "Process",
      code: "Escape",
      isComposing: true,
    });
    fireEvent.compositionEnd(box()!);
    fireEvent.keyDown(box()!, { key: "Escape", code: "Escape" });
    expect(box()).toBeNull();
    expect(onWindow).not.toHaveBeenCalled();
    window.removeEventListener("keydown", onWindow);
  });

  it("글을 띄운 채 화면을 떠나면 남의 화면에서도 바로 지운다", async () => {
    const { seen, hover } = await setup();
    hover();
    slash();
    await userEvent.keyboard("안녕");
    await waitFor(() => expect(seen()).toBe("안녕"));
    cleanup();
    expect(seen()).toBeNull();
  });

  it("닫으면 쓰던 단추로 초점을 돌려준다", async () => {
    const { hover } = await setup();
    const button = screen.getByRole("button", { name: "숙소" });
    button.focus();
    hover();
    slash(button);
    expect(document.activeElement).toBe(box());
    fireEvent.keyDown(box()!, { key: "Enter", code: "Enter" });
    expect(document.activeElement).toBe(button);
  });

  it("글을 쓰는 칸의 /는 그 칸의 글자다", async () => {
    const { hover } = await setup();
    hover();
    expect(slash(screen.getByRole("searchbox", { name: "장소 검색" }))).toBe(
      true,
    );
    expect(box()).toBeNull();
  });

  it("지도 밖이거나 보드 보기면 열지 않고 까닭을 알린다", async () => {
    const { hover } = await setup();
    slash();
    expect(box()).toBeNull();
    expect(note()).toContain("지도 위에 마우스를 두고");

    hover();
    await userEvent.click(screen.getByRole("button", { name: "보드 보기" }));
    slash();
    expect(box()).toBeNull();
  });

  it("끊기면 닫고, 끊긴 동안에는 열지 않는다", async () => {
    const { seen, hover, connect } = await setup();
    hover();
    slash();
    await userEvent.keyboard("안녕");
    connect("disconnected");
    expect(box()).toBeNull();
    await waitFor(() => expect(seen()).toBeNull());
    slash();
    expect(box()).toBeNull();
    expect(note()).toContain("연결이 끊겨");
  });

  it("보기 권한도 쓸 수 있다", async () => {
    const { seen, hover } = await setup({ role: "VIEW" });
    hover();
    slash();
    await userEvent.keyboard("좋아요");
    await waitFor(() => expect(seen()).toBe("좋아요"));
  });

  it("휴대폰에서는 쓰지 못한다", async () => {
    const { hover } = await setup({ phone: true });
    hover();
    expect(slash()).toBe(true);
    expect(box()).toBeNull();
    expect(note()).toBeNull();
  });
});
