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
import { confirmLodging } from "../collab/lodging";
import {
  createDroppedPin,
  readPin,
  setPinCategory,
  type Category,
} from "../collab/pins";
import {
  confirmPin,
  readRoute,
  setPinDay,
  unconfirmPin,
} from "../collab/route";
import { tripMaps } from "../collab/tripDoc";
import { vote } from "../collab/votes";
import type { ConnectionState } from "../realtime/tripConnection";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { TripMapScreen } from "./TripMapScreen";

// 보드 보기(F-07, 결정 0038)를 여행 화면에서 켜서 본다.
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
const REMOTE = { participantId: "p-owner", origin: "remote" } as const;

const groups: Awareness[][] = [];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  for (const group of groups.splice(0)) {
    destroyAwareness(...group);
  }
});

async function openBoard({
  role = "EDIT",
  fill,
}: {
  role?: "EDIT" | "VIEW";
  fill?: (doc: Y.Doc) => void;
} = {}) {
  const api = fakeFetch({
    [`GET /api/places/search?${new URLSearchParams({ query: "busan", page: "1" })}`]:
      { status: 200, body: { places: [], isEnd: true } },
    "GET /api/places/address?lat=35.1&lng=129": {
      status: 200,
      body: { address: "부산 동구", roadAddress: null },
    },
  });
  vi.stubGlobal("fetch", api.fetch);
  const doc = new Y.Doc();
  fill?.(doc);
  const group = createAwarenessGroup(2);
  groups.push(group);
  const [mine, theirs] = group as [Awareness, Awareness];
  const loader = fakeMapLoader();
  render(
    <MemoryRouter>
      <TripMapScreen
        trip={trip}
        participants={participants}
        meId="p-minji"
        token="token-a"
        readOnly={role === "VIEW"}
        connection={{
          doc,
          awareness: mine,
          getState: () => synced,
          subscribe: () => () => undefined,
          reconnect: () => undefined,
          destroy: () => undefined,
        }}
        state={synced}
        owner={null}
        loadMap={loader}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  await userEvent.click(screen.getByRole("button", { name: "보드 보기" }));
  return { doc, theirs };
}

let clock = 0;
function add(doc: Y.Doc, id: string, category: Category = "sight") {
  clock += 1;
  const at = clock;
  return createDroppedPin(
    doc,
    { position: { lat: 35.1, lng: 129 }, name: id, category },
    { ...REMOTE, newId: () => id, now: () => at },
  );
}
function addStop(doc: Y.Doc, id: string, day: number | null) {
  add(doc, id);
  confirmPin(doc, id, day, REMOTE);
}

const board = () => within(screen.getByRole("region", { name: "보드" }));
const column = (name: string) => board().getByRole("region", { name });
/** 칸에 보이는 카드 이름 */
const cards = (name: string) =>
  [...column(name).querySelectorAll(".board-card strong")].map(
    (e) => e.textContent,
  );
const grip = (name: string) =>
  board().getByRole("button", { name: `${name} 옮기기` });
const stopsOf = (doc: Y.Doc, day: number) =>
  readRoute(doc, 3).days.get(day) ?? [];

function pointer(
  target: EventTarget,
  type: string,
  x: number,
  y: number,
  pointerType = "mouse",
) {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType,
        button: 0,
        buttons: type === "pointerup" ? 0 : 1,
        clientX: x,
        clientY: y,
      }),
    );
  });
}

/** Day 칸의 카드들이 위에서부터 40px씩 있는 것처럼 하고, 포인터가 그 칸 위에 있게 한다 */
function hover(name: string) {
  const target = column(name);
  [...target.querySelectorAll("[data-route-row]")].forEach((row, i) => {
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 100 + i * 40, 200, 40),
    );
  });
  document.elementFromPoint = vi.fn(() => target);
}

describe("보드 보기 (F-07, W41)", () => {
  it("후보와 Day 칸을 나란히 보여 주고, 밤마다 정한 숙소를 시작과 끝에 둔다", async () => {
    await openBoard({
      fill: (doc) => {
        add(doc, "국제시장", "food");
        add(doc, "흰여울");
        vote(doc, "흰여울", "p-owner", "remote");
        addStop(doc, "부산역", 1);
        addStop(doc, "감천", 1);
        addStop(doc, "동백섬", 2);
        addStop(doc, "미정", null);
        add(doc, "광안리 숙소", "lodging");
        add(doc, "남포 숙소", "lodging");
        confirmLodging(doc, "광안리 숙소", [1, 2], REMOTE);
      },
    });

    // 득표순 후보, 그 아래 Day를 정하지 않은 확정 장소
    expect(cards("후보")).toEqual(["흰여울", "국제시장", "남포 숙소", "미정"]);
    expect(cards("Day 1")).toEqual(["부산역", "감천", "광안리 숙소"]);
    expect(cards("Day 2")).toEqual(["광안리 숙소", "동백섬", "광안리 숙소"]);
    expect(cards("Day 3")).toEqual(["광안리 숙소"]);
    expect(within(column("Day 2")).getByText("숙소에서 출발")).toBeTruthy();
    expect(within(column("Day 2")).getByText("숙소에서 묵어요")).toBeTruthy();
    // 모든 밤이 정해져 남은 숙소는 탈락이다. 숙소 카드는 끌 수 없다.
    expect(within(column("후보")).getByText(/탈락/)).toBeTruthy();
    expect(board().queryByRole("button", { name: /숙소 옮기기$/ })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "지도 보기" }));
    expect(screen.queryByRole("region", { name: "보드" })).toBeNull();
  });

  it("후보를 Day 칸의 두 카드 사이에 놓으면 그 자리로 확정하고, 되돌리기 한 번에 돌아간다", async () => {
    const { doc } = await openBoard({
      fill: (d) => {
        addStop(d, "부산역", 1);
        addStop(d, "감천", 1);
        add(d, "국제시장");
      },
    });
    hover("Day 1");
    const updates = vi.fn();
    doc.on("update", updates);
    const card = board().getByText("국제시장");

    pointer(card, "pointerdown", 10, 10);
    pointer(card, "pointermove", 10, 130);
    pointer(card, "pointermove", 10, 135);
    expect(
      within(column("Day 1")).getByText(
        "여기에 놓으면 Day 1의 2번째로 확정돼요",
      ),
    ).toBeTruthy();
    // 끄는 동안은 문서에 쓰지 않는다.
    expect(updates).not.toHaveBeenCalled();

    pointer(window, "pointerup", 10, 135);
    expect(updates).toHaveBeenCalledTimes(1);
    expect(stopsOf(doc, 1)).toEqual(["부산역", "국제시장", "감천"]);
    expect(readPin(doc, "국제시장")?.confirmed?.by).toBe("p-minji");
    expect(cards("후보")).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(cards("후보")).toEqual(["국제시장"]);
    expect(cards("Day 1")).toEqual(["부산역", "감천"]);
  });

  it("확정 장소를 후보 칸에 놓으면 Day만 빠지고 확정은 남는다", async () => {
    const { doc } = await openBoard({ fill: (d) => addStop(d, "부산역", 1) });
    hover("후보");
    pointer(grip("부산역"), "pointerdown", 10, 10);
    pointer(window, "pointermove", 40, 40);
    expect(
      within(column("후보")).getByText(/Day만 빠져요. 확정은 그대로예요/),
    ).toBeTruthy();
    pointer(window, "pointerup", 40, 40);

    expect(stopsOf(doc, 1)).toEqual([]);
    expect(readPin(doc, "부산역")?.confirmed?.by).toBe("p-owner");
    expect(
      within(
        board().getByRole("list", {
          name: "Day를 정하지 않은 확정 장소 카드",
        }),
      ).getByText("부산역"),
    ).toBeTruthy();
  });

  it("후보와 기간 밖 Day의 장소를 후보 칸에 다시 놓아도 쓰지 않는다", async () => {
    const { doc } = await openBoard({
      fill: (d) => {
        add(d, "국제시장");
        addStop(d, "먼 곳", 7);
      },
    });
    hover("후보");
    const updates = vi.fn();
    doc.on("update", updates);
    for (const name of ["국제시장", "먼 곳"]) {
      pointer(grip(name), "pointerdown", 10, 10);
      pointer(window, "pointermove", 40, 40);
      pointer(window, "pointerup", 40, 40);
    }
    expect(updates).not.toHaveBeenCalled();
    expect(tripMaps(doc).stops.get("먼 곳")).toMatchObject({ day: 7 });
  });

  it("손잡이의 화살표로 칸과 순서를 바꾸고 포커스를 지킨다", async () => {
    const { doc } = await openBoard({
      fill: (d) => {
        add(d, "국제시장");
        addStop(d, "부산역", 1);
      },
    });
    grip("국제시장").focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(stopsOf(doc, 1)).toEqual(["부산역", "국제시장"]);
    expect(
      board().getByText("국제시장: Day 1의 2번째로 확정했어요."),
    ).toBeTruthy();
    expect(document.activeElement).toBe(grip("국제시장"));

    await userEvent.keyboard("{ArrowUp}");
    expect(stopsOf(doc, 1)).toEqual(["국제시장", "부산역"]);
    await userEvent.keyboard("{ArrowRight}");
    expect(stopsOf(doc, 2)).toEqual(["국제시장"]);
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}");
    expect(readRoute(doc, 3).unscheduled).toEqual(["국제시장"]);
    expect(document.activeElement).toBe(grip("국제시장"));
  });

  it("끄는 사이 남이 확정하거나 Day를 바꿔도 놓은 자리를 따르고, 확정한 사람은 지킨다", async () => {
    const { doc } = await openBoard({
      fill: (d) => {
        add(d, "국제시장");
        addStop(d, "부산역", 2);
      },
    });
    hover("Day 2");
    pointer(grip("국제시장"), "pointerdown", 10, 10);
    pointer(window, "pointermove", 10, 110);
    act(() => {
      confirmPin(doc, "국제시장", 3, REMOTE);
    });
    expect(
      within(column("Day 2")).getByText("여기에 놓으면 1번째가 돼요"),
    ).toBeTruthy();
    pointer(window, "pointerup", 10, 110);
    expect(stopsOf(doc, 2)).toEqual(["국제시장", "부산역"]);
    expect(readPin(doc, "국제시장")?.confirmed?.by).toBe("p-owner");
  });

  it.each(["Day 1", "Day 2"])(
    "확정 장소를 끄는 사이 남이 확정을 되돌리면 %s에 놓아도 다시 확정하지 않는다",
    async (day) => {
      const { doc } = await openBoard({
        fill: (d) => addStop(d, "부산역", 1),
      });
      hover(day);
      pointer(grip("부산역"), "pointerdown", 10, 10);
      pointer(window, "pointermove", 10, 110);
      act(() => {
        unconfirmPin(doc, "부산역", "remote");
      });
      expect(column(day).querySelector(".board-slot")).toBeNull();
      const updates = vi.fn();
      doc.on("update", updates);
      pointer(window, "pointerup", 10, 110);

      expect(updates).not.toHaveBeenCalled();
      expect(readPin(doc, "부산역")?.confirmed).toBeUndefined();
      expect(cards("후보")).toEqual(["부산역"]);
    },
  );

  it("후보를 끄는 사이 남이 숙소로 바꾸면 놓을 자리를 보여 주지 않고 쓰지 않는다", async () => {
    const { doc } = await openBoard({ fill: (d) => add(d, "국제시장") });
    hover("Day 1");
    pointer(grip("국제시장"), "pointerdown", 10, 10);
    pointer(window, "pointermove", 10, 110);
    expect(column("Day 1").querySelector(".board-slot")).not.toBeNull();
    act(() => {
      setPinCategory(doc, "국제시장", "lodging", "remote");
    });
    expect(column("Day 1").querySelector(".board-slot")).toBeNull();
    pointer(window, "pointerup", 10, 110);
    expect(tripMaps(doc).stops.size).toBe(0);
  });

  it("남의 변경이 바로 보이고, 남이 고른 카드는 그 사람 색 테두리를 두른다", async () => {
    const { doc, theirs } = await openBoard({
      fill: (d) => addStop(d, "부산역", 1),
    });
    act(() => {
      setPinDay(doc, "부산역", 3, "remote");
      theirs.setLocalStateField("participant", {
        id: "p-owner",
        nickname: "진수",
        color: "#2563EB",
      });
      theirs.setLocalStateField("selection", "부산역");
    });
    expect(cards("Day 1")).toEqual([]);
    expect(cards("Day 3")).toEqual(["부산역"]);
    const card = column("Day 3").querySelector<HTMLElement>(".board-card")!;
    expect(card.className).toContain("picked");
    expect(card.style.getPropertyValue("--ring")).toBe("#2563EB");
  });

  it("카드를 누르면 핀 카드를 열고, 끌어 놓은 직후의 누르기는 무시한다", async () => {
    await openBoard({ fill: (d) => add(d, "국제시장") });
    hover("Day 1");
    const main = board().getByText("국제시장").closest("button")!;
    pointer(main, "pointerdown", 10, 10);
    pointer(window, "pointermove", 40, 40);
    pointer(window, "pointerup", 40, 40);
    fireEvent.click(board().getByText("국제시장"));
    expect(screen.queryByRole("heading", { name: "국제시장" })).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 5));
    await userEvent.click(board().getByText("국제시장"));
    expect(screen.getByRole("heading", { name: "국제시장" })).toBeTruthy();
  });

  it("손가락은 손잡이로만 끈다. 카드 위에서는 목록을 민다", async () => {
    const { doc } = await openBoard({ fill: (d) => add(d, "국제시장") });
    hover("Day 1");
    pointer(board().getByText("국제시장"), "pointerdown", 10, 10, "touch");
    pointer(window, "pointermove", 40, 40, "touch");
    expect(document.querySelector(".route-drag-ghost")).toBeNull();
    pointer(window, "pointerup", 40, 40, "touch");
    expect(stopsOf(doc, 1)).toEqual([]);

    pointer(grip("국제시장"), "pointerdown", 10, 10, "touch");
    pointer(window, "pointermove", 40, 40, "touch");
    pointer(window, "pointerup", 40, 40, "touch");
    expect(stopsOf(doc, 1)).toEqual(["국제시장"]);
  });

  it("보기 권한이면 보기만 한다", async () => {
    const { doc } = await openBoard({
      role: "VIEW",
      fill: (d) => {
        add(d, "국제시장");
        addStop(d, "부산역", 1);
      },
    });
    expect(cards("후보")).toEqual(["국제시장"]);
    expect(board().queryByRole("button", { name: /옮기기$/ })).toBeNull();
    hover("Day 1");
    pointer(board().getByText("국제시장"), "pointerdown", 10, 10);
    pointer(window, "pointermove", 40, 40);
    pointer(window, "pointerup", 40, 40);
    expect(stopsOf(doc, 1)).toEqual(["부산역"]);
    expect(screen.queryByRole("button", { name: "후보 보기" })).toBeNull();
    expect(screen.getByRole("button", { name: "지도 보기" })).toBeTruthy();
  });
});
