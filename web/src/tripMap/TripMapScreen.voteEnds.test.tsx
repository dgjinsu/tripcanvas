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
import { confirmPin } from "../collab/route";
import { createSlot, readTripPins, setSlotPick } from "../collab/slots";
import {
  readCandidatesVoteEnd,
  setCandidatesVoteEnd,
  setSlotVoteEnd,
} from "../collab/voteEnds";
import { readVotes, vote } from "../collab/votes";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 투표 마감(결정 0097). 국내 여행이라 마감은 서울 시각이다.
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
const CTX = { participantId: "p-jun", origin: "remote", now: () => 1 };
/** 서울 3월 10일(수) 12:00 */
const NOON = Date.parse("2027-03-10T03:00:00Z");
/** 서울 3월 11일(목) 21:00. 마감 칸의 처음 값이다 */
const TOMORROW_NINE = Date.parse("2027-03-11T12:00:00Z");
const MINUTE = 60_000;

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const place = (doc: Y.Doc, id: string, n = 0) =>
  createDroppedPin(
    doc,
    { position: { lat: 35 + n / 100, lng: 129 }, name: id, category: "food" },
    { ...CTX, newId: () => id, now: () => n },
  );

/** 후보 카페·바다뷰, 그리고 Day 1의 점심 자리(후보 국밥·밀면) */
function fill(doc: Y.Doc): void {
  place(doc, "해변");
  confirmPin(doc, "해변", 1, CTX);
  createSlot(doc, { title: "점심", day: 1 }, { ...CTX, newId: () => "점심" });
  place(doc, "국밥", 1);
  place(doc, "밀면", 2);
  place(doc, "카페", 3);
  place(doc, "바다뷰", 4);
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
  const clock = { now: NOON };
  const now = () => clock.now;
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
        now={now}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  /** 시계를 옮기고 화면으로 돌아온 것처럼 다시 센다 */
  const passTo = (time: number) => {
    clock.now = time;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  };
  return { doc, passTo };
}

const button = (name: string | RegExp, scope = document.body) =>
  within(scope).getByRole("button", { name });
const group = (name: string, scope = document.body) =>
  within(scope).getByRole("group", { name });
/** 마감된 투표의 결과 카드 */
const result = () => document.querySelector(".vote-result")?.textContent;
const candidatesTab = async () => {
  await userEvent.click(screen.getByRole("tab", { name: /후보/ }));
  return screen.getByRole("list", { name: "후보 목록" });
};

describe("후보 목록의 투표 마감", () => {
  it("마감을 정하면 남은 시간을 보여 주고, 바꾸고, 없앤다", async () => {
    const { doc } = await open();
    await candidatesTab();
    await userEvent.click(button("후보 투표 마감 정하기"));
    const box = group("후보 투표 마감");
    // 처음 값은 여행지 시각으로 내일 21:00이다.
    expect(within(box).getByLabelText<HTMLInputElement>("날짜").value).toBe(
      "2027-03-11",
    );
    expect(within(box).getByLabelText<HTMLInputElement>("시각").value).toBe(
      "21:00",
    );
    expect(document.activeElement).toBe(within(box).getByLabelText("날짜"));

    // 지난 때는 받지 않는다.
    fireEvent.change(within(box).getByLabelText("날짜"), {
      target: { value: "2027-03-09" },
    });
    await userEvent.click(button("정하기", box));
    expect(within(box).getByRole("alert").textContent).toBe(
      "지난 시각이에요. 지금보다 뒤로 골라 주세요.",
    );
    expect(readCandidatesVoteEnd(doc)).toBeNull();

    fireEvent.change(within(box).getByLabelText("날짜"), {
      target: { value: "2027-03-11" },
    });
    await userEvent.click(button("정하기", box));
    expect(readCandidatesVoteEnd(doc)).toEqual({
      endsAt: TOMORROW_NINE,
      by: "p-me",
      at: NOON,
    });
    const line = group("후보 투표 마감");
    expect(line.textContent).toMatch(/3월 11일\(목\) 21:00.* 마감/);
    expect(line.textContent).toContain("1일 9시간 남았어요");

    await userEvent.click(button("후보 투표 마감 바꾸기"));
    fireEvent.change(within(line).getByLabelText("시각"), {
      target: { value: "18:30" },
    });
    await userEvent.click(button("정하기", line));
    expect(readCandidatesVoteEnd(doc)?.endsAt).toBe(
      TOMORROW_NINE - 150 * MINUTE,
    );

    await userEvent.click(button("후보 투표 마감 바꾸기"));
    await userEvent.click(button("마감 없애기"));
    expect(readCandidatesVoteEnd(doc)).toBeNull();
    expect(button("후보 투표 마감 정하기")).toBeTruthy();
  });

  it("남이 정한 마감이 지나면 투표가 막히고 1등을 알린다. 정하는 것은 사람이 한다", async () => {
    const { doc, passTo } = await open((d) => {
      fill(d);
      vote(d, "바다뷰", "p-jun", "remote");
      setCandidatesVoteEnd(d, NOON + 30 * MINUTE, CTX);
    });
    const list = await candidatesTab();
    expect(group("후보 투표 마감").textContent).toContain("30분 남았어요");
    await userEvent.click(button("카페에 투표", list));
    expect(readVotes(doc).get("카페")).toHaveLength(1);

    passTo(NOON + 30 * MINUTE);
    expect(group("후보 투표 마감").textContent).toContain("투표가 마감됐어요");
    const ended = button("카페 투표 마감, 투표함", list);
    expect(ended.hasAttribute("disabled")).toBe(true);
    expect(button("바다뷰 투표 마감", list).hasAttribute("disabled")).toBe(
      true,
    );
    // 자리의 후보는 자리를 따른다. 자리에 마감이 없어서 투표할 수 있다.
    expect(button("국밥에 투표", list).hasAttribute("disabled")).toBe(false);
    expect(within(list).getAllByText("‘점심’ 자리 투표를 따라요")).toHaveLength(
      2,
    );
    // 표가 같아도 저절로 확정하지 않는다.
    expect(result()).toBe(
      "카페, 바다뷰가 1표로 동점이에요.하나를 골라 확정해 주세요.",
    );
    expect(
      readTripPins(doc).filter(
        (pin) => ["카페", "바다뷰"].includes(pin.id) && pin.confirmed,
      ),
    ).toEqual([]);

    // 핀 카드에서도, V로도 투표하지 않는다.
    await userEvent.click(button(/^카페(?!에 투표| 투표)/, list));
    const card = group("핀 카드");
    expect(button("투표 마감, 투표함", card).hasAttribute("disabled")).toBe(
      true,
    );
    expect(within(card).getByText("투표가 마감됐어요")).toBeTruthy();
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.keyDown(window, { key: "v", code: "KeyV" });
    expect(readVotes(doc).get("카페")).toHaveLength(1);

    // 확정은 그대로 한다.
    expect(button("확정", card).hasAttribute("disabled")).toBe(false);
  });

  it("1등이 하나면 이름을 알리고 그 카드를 연다. 다시 열면 투표한다", async () => {
    const { doc, passTo } = await open((d) => {
      fill(d);
      vote(d, "카페", "p-jun", "remote");
      setCandidatesVoteEnd(d, NOON + MINUTE, CTX);
    });
    const list = await candidatesTab();
    passTo(NOON + 2 * MINUTE);
    expect(result()).toBe(
      "1등은 카페예요.1표를 받았어요. 표가 많은 곳부터 확정해 주세요.카페 보기",
    );
    await userEvent.click(button("카페 보기"));
    expect(
      within(group("핀 카드")).getByRole("heading", { name: "카페" }),
    ).toBeTruthy();

    await userEvent.click(button("후보 투표 마감 다시 열기"));
    // 지난 마감 대신 처음 값을 넣는다. 장소 카드에도 같은 이름의 칸이 있어 탭 안에서 찾는다.
    await userEvent.click(
      button("정하기", group("후보 투표 마감", screen.getByRole("tabpanel"))),
    );
    expect(readCandidatesVoteEnd(doc)?.endsAt).toBe(TOMORROW_NINE);
    await userEvent.click(button("바다뷰에 투표", list));
    expect(readVotes(doc).get("바다뷰")).toHaveLength(1);
  });

  it("칸을 연 사이 남이 마감을 바꾸거나 없애면 알린다. 정하면 내 값이 남는다", async () => {
    const { doc } = await open((d) => {
      fill(d);
      setCandidatesVoteEnd(d, TOMORROW_NINE, CTX);
    });
    await candidatesTab();
    await userEvent.click(button("후보 투표 마감 바꾸기"));
    const box = group("후보 투표 마감");
    expect(within(box).queryByRole("status")).toBeNull();
    act(() => {
      setCandidatesVoteEnd(doc, TOMORROW_NINE + 60 * MINUTE, CTX);
    });
    expect(within(box).getByRole("status").textContent).toMatch(
      /^그사이 다른 사람이 마감을 바꿨어요\. 지금은 3월 11일\(목\) 22:00.* 마감이에요\.$/,
    );
    act(() => {
      setCandidatesVoteEnd(doc, null, CTX);
    });
    expect(within(box).getByRole("status").textContent).toBe(
      "그사이 다른 사람이 마감을 없앴어요.",
    );
    await userEvent.click(button("정하기", box));
    expect(readCandidatesVoteEnd(doc)?.endsAt).toBe(TOMORROW_NINE);
  });

  it("보기 권한은 마감을 보기만 한다", async () => {
    const { passTo } = await open(
      (d) => {
        fill(d);
        setCandidatesVoteEnd(d, NOON + 90 * MINUTE, CTX);
      },
      { readOnly: true },
    );
    await candidatesTab();
    const line = group("후보 투표 마감");
    expect(line.textContent).toContain("1시간 30분 남았어요");
    expect(within(line).queryByRole("button")).toBeNull();
    passTo(NOON + 90 * MINUTE);
    expect(line.textContent).toContain("투표가 마감됐어요");
    expect(result()).toBe("표가 없어요.");
  });

  it("보기 권한이면 마감이 없을 때 칸을 두지 않는다", async () => {
    await open(fill, { readOnly: true });
    await candidatesTab();
    expect(screen.queryByRole("group", { name: "후보 투표 마감" })).toBeNull();
  });

  it("휴대폰 후보 탭에서도 정한다", async () => {
    const { doc } = await open(fill, { phone: true });
    await candidatesTab();
    await userEvent.click(button("후보 투표 마감 정하기"));
    await userEvent.click(button("정하기", group("후보 투표 마감")));
    expect(readCandidatesVoteEnd(doc)?.endsAt).toBe(TOMORROW_NINE);
  });
});

describe("자리의 투표 마감", () => {
  const dayRoute = () => screen.getByRole("list", { name: "Day 1 동선" });

  it("자리 카드에서 정하고, 지나면 후보를 넣고 빼지 못하고 1등을 정하기로 권한다", async () => {
    const { doc, passTo } = await open((d) => {
      fill(d);
      vote(d, "밀면", "p-jun", "remote");
    });
    fireEvent.click(screen.getByRole("tab", { name: "Day 1" }));
    await userEvent.click(button(/^2점심/, dayRoute()));
    const card = group("핀 카드");
    await userEvent.click(button("‘점심’ 투표 마감 정하기", card));
    const box = group("‘점심’ 투표 마감", card);
    fireEvent.change(within(box).getByLabelText("날짜"), {
      target: { value: "2027-03-10" },
    });
    fireEvent.change(within(box).getByLabelText("시각"), {
      target: { value: "13:00" },
    });
    await userEvent.click(button("정하기", box));
    expect(
      readTripPins(doc).find((pin) => pin.id === "점심")?.slot?.ends,
    ).toEqual({ endsAt: NOON + 60 * MINUTE, by: "p-me", at: NOON });
    expect(group("‘점심’ 투표 마감", card).textContent).toContain(
      "1시간 남았어요",
    );
    expect(button("후보 고르기", card)).toBeTruthy();

    passTo(NOON + 60 * MINUTE);
    expect(within(card).queryByRole("button", { name: "후보 고르기" })).toBe(
      null,
    );
    expect(button("국밥 투표 마감", card).hasAttribute("disabled")).toBe(true);
    expect(result()).toBe(
      "1등은 밀면이에요.1표를 받았어요. ‘이곳으로 정하기’로 정해 주세요.",
    );
    expect(button("밀면 이곳으로 정하기", card).className).toContain("primary");
    expect(button("국밥 이곳으로 정하기", card).className).not.toContain(
      "primary",
    );

    // '정할 것' 목록에도 마감됐다고 적는다.
    await userEvent.click(button("정할 것 2"));
    const list = group("정할 것 목록");
    expect(list.textContent).toContain("투표 마감");
    expect(list.textContent).toContain("후보 2곳 · 최다 1표 · 투표 마감");

    // 정하기는 그대로 한다.
    await userEvent.click(button(/점심/, list));
    await userEvent.click(button("밀면 이곳으로 정하기", list));
    expect(
      readTripPins(doc).find((pin) => pin.id === "점심")?.slot?.choice?.pinId,
    ).toBe("밀면");
  });

  it("마감된 자리에는 장소 카드에서 후보로 넣지 못한다. 후보 탭은 자리를 따른다고 적는다", async () => {
    const { passTo } = await open((d) => {
      fill(d);
      setSlotVoteEnd(d, "점심", NOON + MINUTE, CTX);
    });
    const list = await candidatesTab();
    expect(within(list).getAllByText("‘점심’ 자리 투표를 따라요")).toHaveLength(
      2,
    );
    passTo(NOON + MINUTE);
    expect(
      within(list).getAllByText("‘점심’ 자리 투표가 마감됐어요"),
    ).toHaveLength(2);
    expect(button("국밥 투표 마감", list).hasAttribute("disabled")).toBe(true);
    expect(button("카페에 투표", list).hasAttribute("disabled")).toBe(false);

    await userEvent.click(button(/^카페(?!에 투표| 투표)/, list));
    const pick = button(/점심/, group("핀 카드"));
    expect(pick.hasAttribute("disabled")).toBe(true);
    expect(pick.textContent).toContain("투표 마감");
  });
});
