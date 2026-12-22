// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Participant, Trip } from "../api/endpoints";
import { addComment } from "../collab/comments";
import { addPackingItem, setPacked } from "../collab/packing";
import { recordPayment } from "../collab/payments";
import { confirmPin } from "../collab/route";
import { createDroppedPin, deletePin, readPin } from "../collab/pins";
import { vote } from "../collab/votes";
import { setPresenceField } from "../presence/awareness";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { readNews } from "./newsEvents";
import { newsSeenKey } from "./newsSeen";
import { SETTLE_MS } from "./useNews";
import { TripMapScreen } from "./TripMapScreen";

// 새 소식(결정 0067). 나는 민지(p-minji)다. 준호(p-junho)는 여행에서 내보낸 사람이다.

vi.mock("./newsEvents", async (load) => {
  const real = await load<typeof import("./newsEvents")>();
  return { ...real, readNews: vi.fn(real.readNews) };
});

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
  {
    id: "p-junho",
    nickname: "준호",
    color: "#047857",
    owner: false,
    removed: true,
  },
];
const PEER = Symbol("peer");
const HOUR = 3_600_000;

Element.prototype.scrollIntoView = () => undefined;

const setVisibility = (state: DocumentVisibilityState) => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pin = (doc: Y.Doc, name: string, by: string, at = Date.now()) =>
  act(
    () =>
      void createDroppedPin(
        doc,
        { position: { lat: 35.1, lng: 129 }, name },
        { participantId: by, origin: PEER, now: () => at, newId: () => name },
      ),
  );
const voteFor = (doc: Y.Doc, pinId: string, by: string, at = Date.now()) =>
  act(() => void vote(doc, pinId, by, PEER, () => at));

function setup(
  doc: Y.Doc,
  {
    role = "EDIT",
    mobile = false,
    status = "synced",
    awareness = null,
    onUnknownParticipant,
  }: {
    role?: "EDIT" | "VIEW";
    mobile?: boolean;
    status?: ConnectionState["status"];
    awareness?: TripConnection["awareness"];
    onUnknownParticipant?: () => Promise<void>;
  } = {},
) {
  vi.stubGlobal("fetch", fakeFetch({}).fetch);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: mobile && query === MOBILE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const loadMap = fakeMapLoader();
  const screenOf = (now: ConnectionState["status"]) => {
    const state: ConnectionState = {
      status: now,
      readOnly: role === "VIEW",
      localLoaded: role === "EDIT",
    };
    const connection: TripConnection = {
      doc,
      awareness,
      getState: () => state,
      reconnect: () => undefined,
      subscribe: () => () => undefined,
      destroy: () => undefined,
    };
    return (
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
          loadMap={loadMap}
          {...(onUnknownParticipant ? { onUnknownParticipant } : {})}
        />
      </MemoryRouter>
    );
  };
  // 맞춘 뒤 기다리는 시간만 가짜 타이머로 건너뛴다. userEvent는 진짜 타이머를 쓴다.
  const holdTimers = () =>
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  holdTimers();
  const view = render(screenOf(status));
  const settle = () => {
    act(() => void vi.advanceTimersByTime(SETTLE_MS));
    vi.useRealTimers();
  };
  settle();
  return {
    user: userEvent.setup(),
    settle,
    leave: view.unmount,
    become: (now: ConnectionState["status"]) => {
      holdTimers();
      view.rerender(screenOf(now));
    },
  };
}

/** 한 번 들어와 기준을 만들고 나간다 */
function visitOnce(doc: Y.Doc) {
  setup(doc).leave();
}

const bell = () => screen.getByRole("button", { name: /^새 소식/ });
/** 단추 이름은 보이는 숫자와 숨긴 글로 만든다(결정 0111) */
const bellName = () => bell().textContent;
const panel = () => within(screen.getByRole("group", { name: "새 소식" }));
/** 줄 글에서 " · 1시간 전" 같은 시각을 뺀다. 자정 가까이 돌리면 "어제"의 시각으로 바뀐다 */
const withoutTime = (texts: readonly (string | undefined)[]) =>
  texts.map((text) => text?.replace(/ · [^·]+$/, ""));
const rows = (part: string) => {
  const region = panel().queryByRole("region", { name: part });
  return region === null
    ? []
    : [...region.querySelectorAll(".news-row")].map(
        (row) => row.querySelector(".news-text")?.textContent,
      );
};

describe("새 소식", () => {
  it("처음 들어오면 옛일을 세지 않는다. 다시 들어오면 없는 동안 남이 한 일만 센다", async () => {
    const doc = new Y.Doc();
    pin(doc, "국제시장", "p-owner", Date.now() - 48 * HOUR);
    const first = setup(doc);
    expect(bellName()).toBe("새 소식");
    await first.user.click(bell());
    expect(rows("새로 바뀐 것")).toEqual([]);
    expect(rows("지난 소식")).toHaveLength(1);
    first.leave();

    pin(doc, "감천마을", "p-junho", Date.now() - 2 * HOUR);
    pin(doc, "내 장소", "p-minji", Date.now() - HOUR);
    voteFor(doc, "국제시장", "p-owner", Date.now() - HOUR);
    const { user, leave } = setup(doc);
    expect(bellName()).toBe("새 소식 2개");
    await user.click(bell());
    expect(withoutTime(rows("새로 바뀐 것"))).toEqual([
      "진수가 국제시장에 투표했어요",
      "준호가 감천마을을 후보로 넣었어요",
    ]);
    expect(bellName()).toBe("새 소식");
    leave();
    setup(doc);
    expect(bellName()).toBe("새 소식");
    // 장소 이름은 이 기기에 적지 않는다(결정 0007).
    expect(localStorage.getItem(newsSeenKey("t-1"))).not.toMatch(/[가-힣]/);
  });

  it("나를 부른 댓글은 다른 소식보다 위에 모으고 종의 수에 센다(결정 0075)", async () => {
    const doc = new Y.Doc();
    pin(doc, "감천문화마을", "p-owner", Date.now() - 48 * HOUR);
    visitOnce(doc);
    act(
      () =>
        void addComment(doc, "감천문화마을", "<@p-minji> 같이 가요", {
          participantId: "p-owner",
          now: () => Date.now() - 3 * HOUR,
        }),
    );
    pin(doc, "국제시장", "p-owner", Date.now() - HOUR);
    const { user } = setup(doc);
    expect(bellName()).toBe("새 소식 2개");
    await user.click(bell());
    expect(withoutTime(rows("나를 불렀어요"))).toEqual([
      "진수가 감천문화마을 댓글에서 나를 불렀어요",
    ]);
    expect(withoutTime(rows("새로 바뀐 것"))).toEqual([
      "진수가 국제시장을 후보로 넣었어요",
    ]);
    expect(panel().getByText("@민지 같이 가요")).toBeTruthy();
    const regions = panel()
      .getAllByRole("region")
      .flatMap((r) => r.getAttribute("aria-label") ?? []);
    expect(regions).toEqual(["나를 불렀어요", "새로 바뀐 것", "지난 소식"]);
  });

  it("서버와 맞추기 전에는 처음 온 사람의 기준을 세우지 않는다", () => {
    const doc = new Y.Doc();
    const { become, settle } = setup(doc, { status: "disconnected" });
    pin(doc, "국제시장", "p-owner", Date.now() - HOUR);
    expect(localStorage.getItem(newsSeenKey("t-1"))).toBeNull();
    become("synced");
    // 거절된 사이에 고친 것이 있으면 서버 내용이 신호보다 조금 늦게 온다.
    pin(doc, "감천마을", "p-owner", Date.now() - HOUR);
    settle();
    expect(bellName()).toBe("새 소식");
    expect(localStorage.getItem(newsSeenKey("t-1"))).not.toBeNull();
  });

  it("소식을 누르면 카드가 열리고, 돌아오면 새것 표시가 남아 있다. 닫았다 열면 지난 소식이다", async () => {
    const doc = new Y.Doc();
    visitOnce(doc);
    pin(doc, "국제시장", "p-owner", Date.now() - 9 * HOUR);
    pin(doc, "감천마을", "p-owner", Date.now() - 2 * HOUR);
    const { user } = setup(doc);
    await user.click(bell());
    await user.click(
      panel().getByRole("button", { name: /진수가 국제시장을 후보로/ }),
    );
    const card = within(screen.getByRole("group", { name: "핀 카드" }));
    expect(card.getByRole("heading", { name: "국제시장" })).toBeTruthy();
    await user.click(card.getByRole("button", { name: "닫기" }));
    expect(document.activeElement).toBe(bell());

    await user.click(bell());
    expect(rows("새로 바뀐 것")).toHaveLength(2);
    await user.click(panel().getByRole("button", { name: "닫기" }));
    await user.click(bell());
    expect(rows("새로 바뀐 것")).toEqual([]);
    expect(rows("지난 소식")).toHaveLength(2);
  });

  it("이어서 넣은 장소는 한 줄로 세고, 펼쳐서 고른다", async () => {
    const doc = new Y.Doc();
    visitOnce(doc);
    for (const name of ["가", "나", "다"]) {
      pin(doc, name, "p-owner", Date.now() - HOUR);
    }
    const { user } = setup(doc);
    expect(bellName()).toBe("새 소식 1개");
    await user.click(bell());
    const row = panel().getByRole("button", { name: /장소 3곳을/ });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    await user.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    await user.click(panel().getByRole("button", { name: "나" }));
    expect(
      within(screen.getByRole("group", { name: "핀 카드" })).getByRole(
        "heading",
        { name: "나" },
      ),
    ).toBeTruthy();
  });

  it("보는 동안 들어온 것은 세지 않고, 탭이 숨었거나 자리를 비웠으면 센다", () => {
    const doc = new Y.Doc();
    setup(doc);
    pin(doc, "국제시장", "p-owner");
    expect(bellName()).toBe("새 소식");

    act(() => setVisibility("hidden"));
    voteFor(doc, "국제시장", "p-owner");
    act(() => setVisibility("visible"));
    expect(bellName()).toBe("새 소식 1개");

    // 켜 둔 채 10분 동안 아무것도 하지 않았다.
    const later = Date.now() + 600_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    voteFor(doc, "국제시장", "p-junho", later);
    expect(bellName()).toBe("새 소식 2개");
    act(() => void window.dispatchEvent(new Event("pointermove")));
    pin(doc, "감천마을", "p-junho", later);
    expect(bellName()).toBe("새 소식 2개");
  });

  it("보는 동안 불려도 센다(결정 0075)", () => {
    const doc = new Y.Doc();
    pin(doc, "국제시장", "p-owner", Date.now() - HOUR);
    setup(doc);
    act(
      () =>
        void addComment(doc, "국제시장", "<@p-minji> 봐줘", {
          participantId: "p-owner",
        }),
    );
    expect(bellName()).toBe("새 소식 1개");
  });

  it("끊겼던 사람의 옛일과, 내가 끊긴 동안의 일은 보는 중에 들어와도 센다", () => {
    const doc = new Y.Doc();
    const { become, settle } = setup(doc);
    pin(doc, "국제시장", "p-owner", Date.now() - 3 * HOUR);
    expect(bellName()).toBe("새 소식 1개");
    become("disconnected");
    become("connected");
    voteFor(doc, "국제시장", "p-owner");
    become("synced");
    pin(doc, "감천마을", "p-junho");
    settle();
    expect(bellName()).toBe("새 소식 3개");
    pin(doc, "자갈치", "p-owner");
    expect(bellName()).toBe("새 소식 3개");
  });

  it("시각이 먼 앞날이거나 0이어도 패널을 열면 새것이 사라진다", async () => {
    const doc = new Y.Doc();
    visitOnce(doc);
    pin(doc, "가", "p-owner", Date.now() + 900 * 24 * HOUR);
    pin(doc, "나", "p-junho", 0);
    const { user, leave } = setup(doc);
    expect(bellName()).toBe("새 소식 2개");
    await user.click(bell());
    expect(rows("새로 바뀐 것")).toEqual([
      "진수가 가를 후보로 넣었어요",
      "준호가 나를 후보로 넣었어요",
    ]);
    expect(panel().getByText("언제인지 알 수 없어요")).toBeTruthy();
    leave();
    setup(doc);
    expect(bellName()).toBe("새 소식");
  });

  it("핀 카드에서 읽은 댓글은 새 소식으로 다시 세지 않는다", async () => {
    const doc = new Y.Doc();
    pin(doc, "국제시장", "p-owner");
    visitOnce(doc);
    act(() => {
      addComment(doc, "국제시장", "주차가 안 돼", {
        participantId: "p-owner",
        now: () => Date.now() - HOUR,
      });
    });
    const { user } = setup(doc);
    expect(bellName()).toBe("새 소식 1개");
    await user.click(screen.getByRole("tab", { name: /후보/ }));
    const list = screen.getByRole("list", { name: "후보 목록" });
    await user.click(
      within(list).getByRole("button", { name: /^국제시장.*댓글/ }),
    );
    expect(bellName()).toBe("새 소식");
  });

  it("보기 권한과 휴대폰에서도 쓴다. 준비물 소식은 준비물을 연다", async () => {
    const doc = new Y.Doc();
    visitOnce(doc);
    act(() => {
      const id = addPackingItem(
        doc,
        { text: "우산", each: false },
        { origin: PEER },
      )!;
      setPacked(doc, id, true, { participantId: "p-owner", origin: PEER });
    });
    const before = Y.encodeStateAsUpdate(doc);
    const { user } = setup(doc, { role: "VIEW", mobile: true });
    expect(bellName()).toBe("새 소식 1개");
    await user.click(bell());
    await user.click(panel().getByRole("button", { name: /‘우산’을 챙겼/ }));
    expect(screen.getByRole("group", { name: "준비물 목록" })).toBeTruthy();
    expect(Y.encodeStateAsUpdate(doc)).toEqual(before);
  });

  it("남이 보낸 돈을 적으면 소식이고, 누르면 가계부를 연다(결정 0100)", async () => {
    const doc = new Y.Doc();
    visitOnce(doc);
    act(
      () =>
        void recordPayment(
          doc,
          { from: "p-owner", to: "p-minji", won: 12_000 },
          { origin: PEER, participantId: "p-owner" },
        ),
    );
    const { user } = setup(doc);
    expect(bellName()).toBe("새 소식 1개");
    await user.click(bell());
    await user.click(
      panel().getByRole("button", { name: /나에게 12,000원 보냈어요/ }),
    );
    expect(screen.getByRole("group", { name: "공동 가계부" })).toBeTruthy();
  });

  it("남의 커서나 선택이 바뀌어도 다시 계산하지 않는다", () => {
    const doc = new Y.Doc();
    pin(doc, "국제시장", "p-owner");
    const [mine, other] = createAwarenessGroup(2);
    setup(doc, { awareness: mine! });
    act(() =>
      setPresenceField(other!, "participant", {
        id: "p-owner",
        nickname: "진수",
        color: "#2563EB",
      }),
    );
    const calls = vi.mocked(readNews).mock.calls.length;
    for (let i = 0; i < 20; i += 1) {
      act(() =>
        setPresenceField(other!, "cursor", {
          lat: 35 + i / 100,
          lng: 129,
          t: i,
        }),
      );
    }
    act(() => setPresenceField(other!, "selection", "국제시장"));
    expect(vi.mocked(readNews).mock.calls.length).toBe(calls);
    cleanup();
    destroyAwareness(mine!, other!);
  });

  describe("지운 장소(결정 0078)", () => {
    /** 진수가 Day 3 동선의 장소를 지웠다. 준호의 표가 있었다 */
    const deleted = (doc: Y.Doc) =>
      act(() => {
        createDroppedPin(
          doc,
          { position: { lat: 35.1, lng: 129 }, name: "이기대공원" },
          { participantId: "p-owner", origin: PEER, newId: () => "p1" },
        );
        confirmPin(doc, "p1", 3, { participantId: "p-owner", origin: PEER });
        vote(doc, "p1", "p-junho", PEER);
        deletePin(doc, "p1", { participantId: "p-owner", origin: PEER });
      });
    const deletedPanel = () =>
      within(screen.getByRole("group", { name: "지운 장소" }));

    it("새 소식의 지운 줄을 누르면 지운 장소가 열리고, 되살리면 같은 핀이 돌아와 카드를 연다", async () => {
      const doc = new Y.Doc();
      visitOnce(doc);
      deleted(doc);
      const { user } = setup(doc);
      await user.click(bell());
      await user.click(
        panel().getByRole("button", { name: /진수.*이기대공원을 지웠어요/ }),
      );
      const list = deletedPanel();
      expect(list.getByText("이기대공원")).toBeTruthy();
      expect(list.getByText(/진수가 지웠어요/)).toBeTruthy();
      expect(list.getByText("Day 3 동선 · 표 1")).toBeTruthy();

      await user.click(
        list.getByRole("button", { name: "이기대공원 되살리기" }),
      );
      expect(readPin(doc, "p1")?.name).toBe("이기대공원");
      expect(list.getByRole("status").textContent).toContain(
        "이기대공원을 되살렸어요.",
      );
      expect(list.queryByText("Day 3 동선 · 표 1")).toBeNull();
      await user.click(list.getByRole("button", { name: "카드 보기" }));
      expect(screen.getByRole("group", { name: "핀 카드" })).toBeTruthy();
    });

    it("보기 권한이면 목록만 보여 준다", async () => {
      const doc = new Y.Doc();
      deleted(doc);
      const before = Y.encodeStateAsUpdate(doc);
      const { user } = setup(doc, { role: "VIEW" });
      await user.click(bell());
      await user.click(panel().getByRole("button", { name: "지운 장소 보기" }));
      expect(deletedPanel().getByText("이기대공원")).toBeTruthy();
      expect(
        deletedPanel().queryByRole("button", { name: /되살리기/ }),
      ).toBeNull();
      expect(deletedPanel().getByText(/보기 전용이라/)).toBeTruthy();
      expect(Y.encodeStateAsUpdate(doc)).toEqual(before);
    });

    it("서버와 맞추기 전에는 되살리기를 누를 수 없다", async () => {
      const doc = new Y.Doc();
      deleted(doc);
      const before = Y.encodeStateAsUpdate(doc);
      const { user } = setup(doc, { status: "disconnected" });
      await user.click(bell());
      await user.click(panel().getByRole("button", { name: "지운 장소 보기" }));
      const button = deletedPanel().getByRole("button", {
        name: "이기대공원 되살리기",
      });
      expect((button as HTMLButtonElement).disabled).toBe(true);
      expect(
        deletedPanel().getByText("연결되면 되살릴 수 있어요."),
      ).toBeTruthy();
      await user.click(button);
      expect(Y.encodeStateAsUpdate(doc)).toEqual(before);
    });

    it("목록에 없는 사람이 지웠으면 참여자 목록을 다시 받는다", () => {
      const doc = new Y.Doc();
      act(() => {
        createDroppedPin(
          doc,
          { position: { lat: 35.1, lng: 129 }, name: "이기대공원" },
          { participantId: "p-owner", origin: PEER, newId: () => "p1" },
        );
        deletePin(doc, "p1", { participantId: "p-new", origin: PEER });
      });
      const onUnknownParticipant = vi.fn(() => Promise.resolve());
      setup(doc, { onUnknownParticipant });
      expect(onUnknownParticipant).toHaveBeenCalledTimes(1);
    });
  });
});
