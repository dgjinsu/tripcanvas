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
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Trip } from "../api/endpoints";
import {
  createDroppedPin,
  createKakaoPin,
  deletePin,
  renamePin,
} from "../collab/pins";
import { confirmPin, moveStop, readRoute } from "../collab/route";
import { setPinArriveAt } from "../collab/schedule";
import { createSlot } from "../collab/slots";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 동선 정리 제안(결정 0066)
const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "busan",
};
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const REMOTE = "remote";
const ctx = { participantId: "p-me", origin: REMOTE };

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

/** 남북으로 한 줄에 선 자리. 1이 약 1.1km다 */
function addPin(doc: Y.Doc, name: string, n: number, day = 1) {
  const position = { lat: 35 + n / 100, lng: 129 };
  const id = createDroppedPin(doc, { position }, ctx);
  renamePin(doc, id, name, REMOTE);
  confirmPin(doc, id, day, ctx);
  return id;
}

/** 가 → 라 → 나 → 다. 가 → 나 → 다 → 라가 짧다 */
function zigzag(doc: Y.Doc) {
  addPin(doc, "가", 0);
  addPin(doc, "라", 9);
  addPin(doc, "나", 1);
  addPin(doc, "다", 8);
}

async function open(
  fill: (doc: Y.Doc) => void,
  { phone = false, role = "EDIT" }: { phone?: boolean; role?: string } = {},
) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phone && query === MOBILE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const api = fakeFetch({});
  vi.stubGlobal("fetch", api.fetch);
  const doc = new Y.Doc();
  fill(doc);
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => synced,
    reconnect: () => undefined,
    subscribe: () => () => undefined,
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  const now = () => Date.parse("2027-01-01T12:00:00+09:00");
  render(
    <MemoryRouter>
      <TripMapScreen
        trip={trip}
        participants={[
          { id: "p-me", nickname: "나", color: "#2563EB", owner: true },
        ]}
        meId="p-me"
        token="token-a"
        readOnly={role === "VIEW"}
        connection={connection}
        state={synced}
        owner={null}
        loadMap={loader}
        now={now}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  // 이동 시간, 시작 시각, 정리 제안은 Day 탭에만 있다. 넓은 화면은 전체 탭으로 열린다(결정 0070).
  if (!phone) {
    fireEvent.click(screen.getByRole("tab", { name: "Day 1" }));
  }
  const names = () =>
    (readRoute(doc, 3).days.get(1) ?? []).map(
      (id) =>
        (doc.getMap("pins").get(id) as Y.Map<unknown>).get("name") as string,
    );
  const tidyLines = () =>
    loader
      .created()!
      .lines()
      .filter((line) => line.style.width === 12);
  return { doc, names, tidyLines, calls: api.calls };
}

const offer = () => screen.queryByRole("button", { name: "순서 보기" });
const panel = () => screen.queryByRole("group", { name: "동선 정리 제안" });
const apply = () =>
  within(panel()!).getByRole("button", { name: "이 순서로 바꾸기" });
const undo = () => fireEvent.keyDown(window, { key: "z", ctrlKey: true });
const idOf = (doc: Y.Doc, at: number) => readRoute(doc, 3).days.get(1)![at]!;

describe("동선 정리 제안", () => {
  it("한 줄로 알리고, 펼치면 두 순서와 거리를 견주고 지도에 그린다. 저절로 바꾸지 않는다", async () => {
    const { names, tidyLines, calls } = await open(zigzag);
    expect(offer()!.parentElement!.textContent).toBe(
      "순서를 바꾸면 16.7km 줄어요순서 보기",
    );
    expect(tidyLines()).toHaveLength(0);

    fireEvent.click(offer()!);
    expect(document.activeElement).toBe(panel());
    const items = (name: string) =>
      within(screen.getByRole("list", { name }))
        .getAllByRole("listitem")
        .map((item) => item.textContent);
    expect(items("지금 순서")).toEqual([
      "1가",
      "2라자리가 바뀌어요",
      "3나",
      "4다",
    ]);
    expect(items("바꾸면 순서")).toEqual([
      "1가",
      "2나",
      "3다",
      "4라자리가 바뀌어요",
    ]);
    expect(panel()!.textContent).toContain("지금 26.7km");
    expect(panel()!.textContent).toContain("바꾸면 10.0km");
    expect(tidyLines().map((line) => line.path.length)).toEqual([4]);
    expect(names()).toEqual(["가", "라", "나", "다"]);

    fireEvent.keyDown(panel()!, { key: "Escape" });
    expect(panel()).toBeNull();
    expect(tidyLines()).toHaveLength(0);
    expect(document.activeElement).toBe(offer());
    expect(calls.filter((c) => c.url.includes("travel-time"))).toEqual([]);
  });

  it("누르면 한 번에 바뀌고 되돌리기 한 번에 모두 돌아온다", async () => {
    const { names, tidyLines } = await open(zigzag);
    fireEvent.click(offer()!);
    fireEvent.click(apply());
    expect(names()).toEqual(["가", "나", "다", "라"]);
    expect(panel()).toBeNull();
    expect(offer()).toBeNull();
    expect(tidyLines()).toHaveLength(0);
    expect(document.activeElement?.textContent).toContain("순서를 바꿨어요.");

    undo();
    expect(names()).toEqual(["가", "라", "나", "다"]);
    expect(offer()).not.toBeNull();
    expect(screen.queryByText(/순서를 바꿨어요/)).toBeNull();
  });

  it("보는 사이 남이 순서를 바꾸면 바꾸지 않고 알린다. 새 제안을 다시 볼 수 있다", async () => {
    const { doc, names, tidyLines } = await open(zigzag);
    fireEvent.click(offer()!);
    const button = apply();
    button.focus();
    act(() => {
      moveStop(doc, idOf(doc, 3), 1, null, idOf(doc, 0), REMOTE);
    });
    expect(panel()!.textContent).toContain("그사이 Day 1의 동선이 바뀌었어요.");
    expect(tidyLines()).toHaveLength(0);
    expect(names()).toEqual(["다", "가", "라", "나"]);
    // 같은 단추가 남아 초점을 잃지 않는다. 눌러도 문서는 그대로다.
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(names()).toEqual(["다", "가", "라", "나"]);
    expect(tidyLines()).toHaveLength(1);
    fireEvent.click(apply());
    expect(names()).not.toEqual(["다", "가", "라", "나"]);
  });

  it("화면이 다시 그려지기 전에 눌러도 바뀐 문서를 덮지 않고 알린다", async () => {
    const { doc, names } = await open(zigzag);
    fireEvent.click(offer()!);
    const button = apply();
    act(() => {
      deletePin(doc, idOf(doc, 3), { participantId: "u1", origin: REMOTE });
      button.click();
    });
    expect(names()).toEqual(["가", "라", "나"]);
    expect(panel()!.textContent).toContain("순서는 바꾸지 않았어요.");
  });

  it("더 줄일 것이 없어지면 닫기만 남는다", async () => {
    const { doc } = await open(zigzag);
    fireEvent.click(offer()!);
    act(() => {
      moveStop(doc, idOf(doc, 1), 1, idOf(doc, 3), null, REMOTE);
    });
    fireEvent.click(within(panel()!).getByRole("button", { name: "닫기" }));
    expect(panel()).toBeNull();
    expect(offer()).toBeNull();
  });

  it("줄지 않는 날, 방문 시각을 지킬 수 없는 날, 보기 권한에는 보이지 않는다", async () => {
    await open((doc) => {
      addPin(doc, "가", 0);
      addPin(doc, "나", 1);
      addPin(doc, "다", 2);
    });
    expect(offer()).toBeNull();
    cleanup();
    await open((doc) => {
      zigzag(doc);
      [10, 12, 15, 18].forEach((hour, at) =>
        setPinArriveAt(doc, idOf(doc, at), hour * 60, REMOTE),
      );
    });
    expect(offer()).toBeNull();
    cleanup();
    await open(zigzag, { role: "VIEW" });
    expect(offer()).toBeNull();
  });

  it("정하지 않은 자리와 못 찾은 장소는 제자리에 두고 몇 곳인지 적는다", async () => {
    const { names } = await open((doc) => {
      addPin(doc, "가", 0);
      createSlot(doc, { title: "점심", day: 1 }, ctx);
      addPin(doc, "라", 9);
      addPin(doc, "나", 1);
      addPin(doc, "다", 8);
    });
    fireEvent.click(offer()!);
    expect(panel()!.textContent).toContain(
      "위치를 모르는 1곳은 제자리에 뒀어요.",
    );
    fireEvent.click(apply());
    expect(names()).toEqual(["가", "점심", "나", "다", "라"]);
  });

  it("위치를 찾는 중이면 기다린다. 찾지 못하면 빼고 제안한다", async () => {
    let answer: (response: Response) => void = () => undefined;
    const waiting = new Promise<Response>((resolve) => (answer = resolve));
    const { doc } = await open(zigzag);
    const lookup = vi.fn(() => waiting);
    vi.stubGlobal("fetch", lookup);
    act(() => {
      const id = createKakaoPin(doc, { placeId: "77", query: "어디" }, ctx);
      confirmPin(doc, id, 1, ctx);
    });
    await waitFor(() => expect(lookup).toHaveBeenCalled());
    expect(offer()).toBeNull();
    await act(async () => {
      answer(new Response("{}", { status: 500 }));
      await Promise.resolve();
    });
    await waitFor(() => expect(offer()).not.toBeNull());
  });

  it("다른 Day로 가면 접히고 지도의 선도 사라진다", async () => {
    const { tidyLines } = await open(zigzag);
    fireEvent.click(offer()!);
    expect(tidyLines()).toHaveLength(1);
    fireEvent.click(screen.getByRole("tab", { name: "Day 2" }));
    expect(tidyLines()).toHaveLength(0);
    fireEvent.click(screen.getByRole("tab", { name: "Day 1" }));
    expect(panel()).toBeNull();
    expect(offer()).not.toBeNull();
  });

  it("휴대폰에서도 쓴다", async () => {
    const { names } = await open(zigzag, { phone: true });
    fireEvent.click(offer()!);
    fireEvent.click(apply());
    expect(names()).toEqual(["가", "나", "다", "라"]);
  });
});
