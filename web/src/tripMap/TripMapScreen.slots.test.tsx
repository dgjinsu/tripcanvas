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
import * as Y from "yjs";
import type { Trip } from "../api/endpoints";
import { createDroppedPin } from "../collab/pins";
import { confirmPin, readRoute } from "../collab/route";
import {
  chooseForSlot,
  createSlot,
  readTripPins,
  setSlotPick,
} from "../collab/slots";
import { readVotes, vote } from "../collab/votes";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 투표로 정할 자리와 '정할 것' 목록(결정 0062)
const trip: Trip = {
  id: "t-1",
  title: "부산 1박 2일",
  startDate: "2027-03-14",
  endDate: "2027-03-15",
  region: "busan",
};
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const CTX = { participantId: "p-me", origin: "remote" };

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const place = (doc: Y.Doc, id: string, n = 0) =>
  createDroppedPin(
    doc,
    { position: { lat: 35 + n / 100, lng: 129 }, name: id, category: "food" },
    { ...CTX, newId: () => id },
  );

/** Day 1에 해변, 점심(후보 국밥·밀면) */
function fill(doc: Y.Doc): void {
  place(doc, "해변");
  confirmPin(doc, "해변", 1, CTX);
  createSlot(doc, { title: "점심", day: 1 }, { ...CTX, newId: () => "점심" });
  place(doc, "국밥", 1);
  place(doc, "밀면", 2);
  place(doc, "카페", 3);
  setSlotPick(doc, "점심", "국밥", true, "remote", () => 1);
  setSlotPick(doc, "점심", "밀면", true, "remote", () => 2);
}

async function open(
  setup: (doc: Y.Doc) => void = fill,
  { phone = false, readOnly = false } = {},
) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phone && query === MOBILE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal("fetch", fakeFetch({}).fetch);
  const doc = new Y.Doc();
  setup(doc);
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => synced,
    reconnect: () => undefined,
    subscribe: () => () => undefined,
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  render(
    <MemoryRouter>
      <TripMapScreen
        trip={trip}
        participants={[
          { id: "p-me", nickname: "나", color: "#2563EB", owner: true },
          { id: "p-jun", nickname: "준호", color: "#C2410C", owner: false },
        ]}
        meId="p-me"
        token="token-a"
        readOnly={readOnly}
        connection={connection}
        state={synced}
        owner={null}
        loadMap={loader}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  // 이동 시간, 시작 시각, 정리 제안은 Day 탭에만 있다. 넓은 화면은 전체 탭으로 열린다(결정 0070).
  if (!phone) {
    fireEvent.click(screen.getByRole("tab", { name: "Day 1" }));
  }
  return doc;
}

const button = (name: string | RegExp, scope = document.body) =>
  within(scope).getByRole("button", { name });
const panel = (name: string) => screen.getByRole("group", { name });
const dayRoute = () => screen.getByRole("list", { name: "Day 1 동선" });
const slotPin = (doc: Y.Doc) =>
  readTripPins(doc).find((pin) => pin.slot !== undefined)!;

describe("투표로 정할 자리", () => {
  it("Day 동선에 자리를 넣으면 카드가 열리고 시각과 메모를 적는다", async () => {
    const doc = await open((d) => {
      place(d, "해변");
      confirmPin(d, "해변", 1, CTX);
    });
    await userEvent.click(button("Day 1에 투표로 정할 자리 넣기"));
    const name = screen.getByLabelText("정할 자리 이름");
    expect(document.activeElement).toBe(name);
    await userEvent.type(name, "저녁 밥집{Enter}");
    const pin = slotPin(doc);
    expect(readRoute(doc, 2).days.get(1)?.at(-1)).toBe(pin.id);
    const card = panel("핀 카드");
    expect(
      within(card).getByRole("heading", { name: "저녁 밥집" }),
    ).toBeTruthy();
    expect(within(card).queryByText("위치를 찾지 못함")).toBeNull();
    expect(within(card).queryByRole("button", { name: "확정" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "숙소" })).toBeNull();

    await userEvent.click(button(/^방문 시각/, card));
    const time = within(card).getByLabelText("방문 시각");
    fireEvent.change(time, { target: { value: "18:00" } });
    fireEvent.blur(time);
    const memo = within(card).getByLabelText("한 줄 메모");
    await userEvent.type(memo, "4명 예약{Enter}");
    expect(slotPin(doc)).toMatchObject({ arriveAt: 1080, memo: "4명 예약" });
    expect(dayRoute().textContent).toContain(
      "저녁 밥집방문 시각 18:00정할 자리 · 후보 없음",
    );
  });

  it("자리 카드에서 후보를 넣고 빼고, 투표하고, 정하고, 되돌린다", async () => {
    const doc = await open();
    await userEvent.click(button(/^2점심/, dayRoute()));
    const card = panel("핀 카드");
    await userEvent.click(button("후보 고르기", card));
    const options = within(card).getByRole("group", { name: "넣을 장소" });
    await userEvent.click(button("카페", options));
    await userEvent.click(button("밀면", options));
    expect(slotPin(doc).slot?.picks).toEqual(["국밥", "카페"]);
    // 자리는 후보 칸이 투표를 맡는다. 자리 자체에는 투표하지 않는다.
    expect(within(card).queryByText(/^투표 \d+표$/)).toBeNull();
    await userEvent.click(button("카페에 투표", card));
    expect(readVotes(doc).get("카페")).toHaveLength(1);
    const list = within(card).getByRole("list", { name: "점심 후보" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.querySelector("strong")?.textContent),
    ).toEqual(["카페", "국밥"]);

    await userEvent.click(button("카페 이곳으로 정하기", card));
    expect(slotPin(doc).slot?.choice?.pinId).toBe("카페");
    expect(document.activeElement).toBe(
      within(card).getByRole("group", { name: "정한 장소" }),
    );
    expect(dayRoute().textContent).toContain("카페점심");
    expect(within(card).queryByText(/에 투표/)).toBeNull();

    await userEvent.click(button("결정 되돌리기", card));
    expect(slotPin(doc).slot?.choice).toBeNull();
  });

  it("후보 장소 카드에서 자리를 고르고, 정해지면 그 자리로 간다", async () => {
    const doc = await open();
    await userEvent.click(screen.getByRole("tab", { name: /후보/ }));
    const candidates = screen.getByRole("list", { name: "후보 목록" });
    await userEvent.click(button("카페", candidates));
    const pick = button(/점심/, panel("핀 카드"));
    expect(pick.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(pick);
    expect(slotPin(doc).slot?.picks).toEqual(["국밥", "밀면", "카페"]);

    act(() => {
      chooseForSlot(doc, "점심", "카페", CTX);
    });
    expect(candidates.textContent).not.toContain("카페");
    const card = panel("핀 카드");
    expect(within(card).queryByRole("button", { name: "확정" })).toBeNull();
    // 정한 장소에 V로 투표하지 않는다.
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.keyDown(window, { key: "v", code: "KeyV" });
    expect(readVotes(doc).size).toBe(0);
    await userEvent.click(button("자리 보기", card));
    expect(
      within(panel("핀 카드")).getByRole("group", { name: "정한 장소" }),
    ).toBeTruthy();
  });

  it("동점이면 알리고, 다른 Day에 확정한 장소는 그렇다고 적는다", async () => {
    await open((doc) => {
      fill(doc);
      vote(doc, "국밥", "p-me", "remote");
      vote(doc, "밀면", "p-jun", "remote");
      confirmPin(doc, "밀면", 2, CTX);
    });
    await userEvent.click(button(/^2점심/, dayRoute()));
    const card = panel("핀 카드");
    expect(within(card).getByRole("status").textContent).toBe(
      "국밥, 밀면이 1표로 동점이에요.",
    );
    expect(within(card).getByText(/이미 Day 2에 있음/)).toBeTruthy();
  });
});

describe("정할 것", () => {
  it("Day를 고른 채 자리를 펼치면 그 자리의 후보가 지도에 나온다", async () => {
    await open();
    const onMap = (id: string) =>
      document.querySelector(`[data-pin-id="${id}"]`) !== null;
    expect(["해변", "국밥", "밀면", "카페"].map(onMap)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    await userEvent.click(button("정할 것 2"));
    await userEvent.click(button(/점심/, panel("정할 것 목록")));
    expect(["해변", "국밥", "밀면", "카페"].map(onMap)).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it("남은 수를 단추에 적고, 자리를 누르면 그 줄에서 정한다", async () => {
    const doc = await open();
    await userEvent.click(button("정할 것 2"));
    const list = panel("정할 것 목록");
    await userEvent.click(button(/Day 1 · 2번째점심후보 2곳/, list));
    await userEvent.click(button("밀면에 투표", list));
    expect(list.textContent).toContain("후보 2곳 · 최다 1표");
    await userEvent.click(button("밀면 이곳으로 정하기", list));
    expect(slotPin(doc).slot?.choice?.pinId).toBe("밀면");
    expect(button("정할 것 1")).toBeTruthy();
    // 정한 줄은 제자리에 펼쳐진 채로 남는다.
    expect(within(list).getByText("결정 되돌리기")).toBeTruthy();
    expect(within(list).getByText("정함")).toBeTruthy();

    // 후보 카드를 보고 돌아와도 펼친 자리가 그대로다.
    await userEvent.click(button(/^국밥/, list));
    expect(panel("핀 카드")).toBeTruthy();
    await userEvent.click(button("정할 것 1"));
    expect(
      within(panel("정할 것 목록")).getByText("결정 되돌리기"),
    ).toBeTruthy();
  });

  it("정하지 않은 밤을 누르면 숙소 비교가 열린다", async () => {
    await open();
    await userEvent.click(button("정할 것 2"));
    await userEvent.click(
      button(/1박째 · .*밤숙소아직 후보가 없어요/, panel("정할 것 목록")),
    );
    expect(panel("숙소 비교")).toBeTruthy();
  });

  it("보기 권한은 후보와 표만 본다", async () => {
    await open(fill, { readOnly: true });
    expect(screen.queryByText("+ 투표로 정할 자리")).toBeNull();
    await userEvent.click(button("정할 것 2"));
    const list = panel("정할 것 목록");
    await userEvent.click(button(/점심/, list));
    expect(within(list).getByRole("list", { name: "점심 후보" })).toBeTruthy();
    expect(
      within(list).queryByRole("button", { name: /투표|정하기|고르기/ }),
    ).toBeNull();
  });

  it("휴대폰에서도 열고 정한다", async () => {
    const doc = await open(fill, { phone: true });
    await userEvent.click(button("정할 것 2"));
    const list = panel("정할 것 목록");
    await userEvent.click(button(/점심/, list));
    await userEvent.click(button("국밥 이곳으로 정하기", list));
    expect(slotPin(doc).slot?.choice?.pinId).toBe("국밥");
  });
});
