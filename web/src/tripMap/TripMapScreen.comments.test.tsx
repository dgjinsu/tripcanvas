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
import type { Participant, Trip } from "../api/endpoints";
import {
  addComment,
  readComments,
  TRIP_COMMENTS_MAX,
} from "../collab/comments";
import { createDroppedPin, readPin, readPins } from "../collab/pins";
import { confirmPin } from "../collab/route";
import { tripMaps } from "../collab/tripDoc";
import { vote } from "../collab/votes";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { commentsSeenKey } from "./commentsSeen";
import { TripMapScreen } from "./TripMapScreen";

// 핀 댓글(결정 0059). 나는 민지(p-minji)이고 진수(p-owner)가 여행을 만들었다.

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
  {
    id: "p-gone",
    nickname: "준호",
    color: "#047857",
    owner: false,
    removed: true,
  },
];
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const REMOTE = Symbol("remote");

// jsdom에는 scrollIntoView가 없다.
const scrollIntoView = vi.fn();
Element.prototype.scrollIntoView = scrollIntoView;

afterEach(() => {
  cleanup();
  scrollIntoView.mockClear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function docWithPins(...names: string[]) {
  const doc = new Y.Doc();
  const ids = names.map((name, i) =>
    createDroppedPin(
      doc,
      { position: { lat: 35.1, lng: 129 + i / 100 }, name },
      { participantId: "p-owner", origin: REMOTE, now: () => i },
    ),
  );
  return { doc, ids };
}

const say = (doc: Y.Doc, pinId: string, by: string, text: string) =>
  addComment(doc, pinId, text, { participantId: by });

async function show(
  doc: Y.Doc,
  {
    role = "EDIT",
    meId = "p-minji",
    onUnknownParticipant,
  }: {
    role?: "EDIT" | "VIEW";
    meId?: string;
    onUnknownParticipant?: () => Promise<void>;
  } = {},
) {
  vi.stubGlobal("fetch", fakeFetch({}).fetch);
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => synced,
    subscribe: () => () => undefined,
    reconnect: () => undefined,
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  const view = render(
    <MemoryRouter>
      <TripMapScreen
        trip={trip}
        participants={participants}
        meId={meId}
        token="token-a"
        readOnly={role === "VIEW"}
        connection={connection}
        state={synced}
        owner={null}
        loadMap={loader}
        {...(onUnknownParticipant ? { onUnknownParticipant } : {})}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  await userEvent.click(screen.getByRole("tab", { name: /후보/ }));
  return view;
}

const rowButton = (name: string) => {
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
  return row;
};
const openCard = (name: string) => userEvent.click(rowButton(name));
const card = () => within(screen.getByRole("group", { name: "핀 카드" }));
const input = () => card().getByLabelText<HTMLTextAreaElement>("댓글 쓰기");
const textsOf = (doc: Y.Doc, pinId: string) =>
  (readComments(doc).get(pinId) ?? []).map((c) => c.text);

describe("핀 댓글", () => {
  it("Enter와 남기기로 쓰고, 남의 댓글이 바로 보인다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    await show(doc);
    await openCard("국제시장");
    expect(card().getByText("댓글 0")).toBeTruthy();

    await userEvent.type(input(), "여긴 주차가 안 돼{Enter}");
    expect(textsOf(doc, ids[0]!)).toEqual(["여긴 주차가 안 돼"]);
    expect(input().value).toBe("");
    // 쓰는 중에는 입력칸이 카드 밖으로 밀리지 않게 따라간다.
    expect(scrollIntoView).toHaveBeenCalled();
    await userEvent.type(input(), "버스로 가자");
    await userEvent.click(card().getByRole("button", { name: "남기기" }));
    // 이어 친 글자가 단축키로 눌리지 않게 입력칸으로 돌아온다.
    expect(document.activeElement).toBe(input());
    act(() => void say(doc, ids[0]!, "p-owner", "좋아"));

    expect(card().getByText("댓글 3")).toBeTruthy();
    expect(
      within(card().getByRole("list", { name: "댓글 3" }))
        .getAllByRole("listitem")
        .map((li) => li.querySelector(".comment-text")?.textContent),
    ).toEqual(["여긴 주차가 안 돼", "버스로 가자", "좋아"]);
    expect(rowButton("국제시장").textContent).toContain("댓글 3");
  });

  it("조합 중의 Enter는 한 번만 쓰고, 빈 글은 쓰지 않는다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    await show(doc);
    await openCard("국제시장");
    fireEvent.change(input(), { target: { value: "좋아" } });
    fireEvent.keyDown(input(), { key: "Enter", isComposing: true });
    expect(textsOf(doc, ids[0]!)).toEqual([]);
    // 조합이 끝나며 줄바꿈 입력이 온다.
    fireEvent.input(input(), {
      target: { value: "좋아\n" },
      inputType: "insertLineBreak",
    });
    expect(textsOf(doc, ids[0]!)).toEqual(["좋아"]);
    await userEvent.type(input(), "   {Enter}");
    expect(textsOf(doc, ids[0]!)).toEqual(["좋아"]);
  });

  it("내 댓글만 지울 수 있고, 되돌리면 돌아온다. 쓰기는 되돌려지지 않는다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    say(doc, ids[0]!, "p-owner", "남의 말");
    await show(doc);
    await openCard("국제시장");
    await userEvent.type(input(), "내 말{Enter}");
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(textsOf(doc, ids[0]!)).toEqual(["남의 말", "내 말"]);

    const erase = card().getAllByRole("button", { name: /댓글 지우기/ });
    expect(erase.map((b) => b.getAttribute("aria-label"))).toEqual([
      "민지의 댓글 지우기: 내 말",
    ]);
    await userEvent.click(erase[0]!);
    expect(textsOf(doc, ids[0]!)).toEqual(["남의 말"]);
    expect(document.activeElement?.textContent).toBe("댓글 1");
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(textsOf(doc, ids[0]!)).toEqual(["남의 말", "내 말"]);
  });

  it("만든 사람은 내보낸 사람의 댓글도 지운다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    say(doc, ids[0]!, "p-gone", "나쁜 말");
    await show(doc, { meId: "p-owner" });
    await openCard("국제시장");
    expect(card().getByText("준호")).toBeTruthy();
    await userEvent.click(
      card().getByRole("button", { name: "준호의 댓글 지우기: 나쁜 말" }),
    );
    expect(textsOf(doc, ids[0]!)).toEqual([]);
  });

  it("보기 권한이면 읽기만 한다. 안 읽음 표시는 쓴다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    say(doc, ids[0]!, "p-minji", "내 말");
    say(doc, ids[0]!, "p-owner", "남의 말");
    await show(doc, { role: "VIEW" });
    expect(rowButton("국제시장").textContent).toContain("새 댓글 있음");
    await openCard("국제시장");
    expect(card().getByText("남의 말")).toBeTruthy();
    expect(card().queryByLabelText("댓글 쓰기")).toBeNull();
    expect(card().queryByRole("button", { name: /댓글 지우기/ })).toBeNull();
    expect(rowButton("국제시장").textContent).not.toContain("새 댓글 있음");
  });

  it("카드를 열면 읽은 것이 되고, 이 기기에만 적는다", async () => {
    const { doc, ids } = docWithPins("국제시장", "해운대");
    say(doc, ids[0]!, "p-owner", "하나");
    say(doc, ids[1]!, "p-owner", "둘");
    const before = Y.encodeStateVector(doc);
    await show(doc);
    expect(rowButton("국제시장").textContent).toContain("새 댓글 있음");
    await openCard("국제시장");
    expect(rowButton("국제시장").textContent).not.toContain("새 댓글 있음");
    expect(rowButton("해운대").textContent).toContain("새 댓글 있음");
    expect(
      JSON.parse(localStorage.getItem(commentsSeenKey("t-1"))!),
    ).toHaveLength(1);
    expect(Y.encodeStateVector(doc)).toEqual(before);

    // 열어 둔 카드에 온 댓글은 바로 읽은 것이다.
    act(() => void say(doc, ids[0]!, "p-owner", "셋"));
    expect(rowButton("국제시장").textContent).not.toContain("새 댓글 있음");
    await userEvent.click(card().getByRole("button", { name: "닫기" }));
    act(() => void say(doc, ids[0]!, "p-owner", "넷"));
    expect(rowButton("국제시장").textContent).toContain("새 댓글 있음");
  });

  it("많으면 최근 세 개만 펴고, 접힌 자리에 안 읽은 것이 있으면 모두 편다", async () => {
    const { doc, ids } = docWithPins("국제시장", "해운대");
    for (let i = 1; i <= 5; i += 1) {
      say(doc, ids[0]!, "p-minji", `말${i}`);
      say(doc, ids[1]!, "p-owner", `새말${i}`);
    }
    await show(doc);
    await openCard("국제시장");
    expect(card().queryByText("말2")).toBeNull();
    expect(card().getByText("말3")).toBeTruthy();
    await userEvent.click(
      card().getByRole("button", { name: "이전 댓글 2개 보기" }),
    );
    expect(card().getByText("말1")).toBeTruthy();

    await openCard("해운대");
    expect(card().getByText("새말1")).toBeTruthy();
  });

  it("접힌 자리에 늦게 온 댓글이 있으면 펴서 보여 준 뒤에 읽은 것으로 적는다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    const put = (id: string, at: number) =>
      tripMaps(doc).comments.set(`${ids[0]!}:${id}`, {
        by: "p-owner",
        at,
        text: `말 ${id}`,
      });
    doc.transact(() => [10, 20, 30, 40].forEach((at) => put(`c${at}`, at)));
    localStorage.setItem(
      commentsSeenKey("t-1"),
      JSON.stringify(["c10", "c20", "c30", "c40"]),
    );
    await show(doc);
    // 끊긴 채 쓴 댓글이 앞선 시각으로 늦게 온다.
    act(() => void put("late", 15));
    expect(rowButton("국제시장").textContent).toContain("새 댓글 있음");
    await openCard("국제시장");
    expect(card().getByText("말 late")).toBeTruthy();
    expect(rowButton("국제시장").textContent).not.toContain("새 댓글 있음");
  });

  it("탭이 숨은 동안 온 댓글은 돌아왔을 때 모두 펴서 보여 주고 읽은 것으로 적는다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    await show(doc);
    await openCard("국제시장");
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    act(() => {
      for (let i = 1; i <= 5; i += 1) {
        say(doc, ids[0]!, "p-owner", `말${i}`);
      }
    });
    expect(rowButton("국제시장").textContent).toContain("새 댓글 있음");
    visibility.mockRestore();
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(card().getByText("말1")).toBeTruthy();
    expect(rowButton("국제시장").textContent).not.toContain("새 댓글 있음");
  });

  it("지우기를 묻는 동안 댓글이 사라지면 묻기를 거두고, 새 댓글이 와도 다시 띄우지 않는다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    say(doc, ids[0]!, "p-owner", "하나");
    await show(doc);
    await openCard("국제시장");
    await userEvent.click(card().getByRole("button", { name: "장소 지우기" }));
    expect(card().getByRole("alertdialog")).toBeTruthy();
    act(() => tripMaps(doc).comments.clear());
    expect(card().queryByRole("alertdialog")).toBeNull();
    act(() => void say(doc, ids[0]!, "p-owner", "둘"));
    expect(card().queryByRole("alertdialog")).toBeNull();
  });

  it("쓰다 만 글은 카드를 닫았다 열어도 남는다", async () => {
    const { doc, ids } = docWithPins("국제시장", "해운대");
    await show(doc);
    await openCard("국제시장");
    await userEvent.type(input(), "쓰다 만");
    await openCard("해운대");
    expect(input().value).toBe("");
    await openCard("국제시장");
    expect(input().value).toBe("쓰다 만");
    expect(textsOf(doc, ids[0]!)).toEqual([]);
  });

  it("상한에 닿으면 알리고 쓰던 글을 지킨다", async () => {
    const { doc, ids } = docWithPins("국제시장", "해운대");
    doc.transact(() => {
      for (let i = 0; i < TRIP_COMMENTS_MAX; i += 1) {
        tripMaps(doc).comments.set(`${ids[1]!}:x${i}`, {
          by: "p-owner",
          at: i,
          text: "말",
        });
      }
    });
    await show(doc);
    await openCard("국제시장");
    await userEvent.type(input(), "하나 더{Enter}");
    expect(card().getByRole("alert").textContent).toContain("1,000개");
    expect(input().value).toBe("하나 더");
  });

  it("댓글이 있는 핀은 확정했어도 지우기 전에 묻는다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    say(doc, ids[0]!, "p-owner", "하나");
    vote(doc, ids[0]!, "p-owner", REMOTE);
    await show(doc);
    await openCard("국제시장");
    const remove = () =>
      userEvent.click(card().getByRole("button", { name: "장소 지우기" }));
    await remove();
    expect(card().getByRole("alertdialog").textContent).toContain(
      "진수가 투표한 장소예요. 댓글이 1개 있어요.지우면 표와 댓글도 함께 지워져요.",
    );
    await userEvent.click(card().getByRole("button", { name: "취소" }));
    act(
      () =>
        void confirmPin(doc, ids[0]!, 1, {
          participantId: "p-owner",
          origin: REMOTE,
        }),
    );
    await remove();
    await userEvent.click(card().getByRole("button", { name: "지우기" }));
    expect(readPins(doc)).toEqual([]);
    expect(tripMaps(doc).comments.size).toBe(0);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(readPin(doc, ids[0]!)).not.toBeNull();
    expect(textsOf(doc, ids[0]!)).toEqual(["하나"]);
  });

  it("목록에 없는 사람의 댓글이면 참여자를 다시 받는다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    say(doc, ids[0]!, "p-new", "안녕");
    const refresh = vi.fn(() => Promise.resolve());
    await show(doc, { onUnknownParticipant: refresh });
    expect(refresh).toHaveBeenCalledTimes(1);
    await openCard("국제시장");
    expect(card().getByText("알 수 없는 사람")).toBeTruthy();
  });

  it("보드와 숙소 비교에도 댓글 수가 보인다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    const stay = createDroppedPin(
      doc,
      {
        position: { lat: 35.1, lng: 129.1 },
        name: "바다 호텔",
        category: "lodging",
      },
      { participantId: "p-owner", origin: REMOTE },
    );
    say(doc, ids[0]!, "p-owner", "하나");
    say(doc, stay, "p-owner", "둘");
    confirmPin(doc, ids[0]!, 1, { participantId: "p-owner", origin: REMOTE });
    await show(doc);
    await userEvent.click(screen.getByRole("button", { name: "보드 보기" }));
    expect(
      within(screen.getByRole("list", { name: "Day 1 카드" })).getByRole(
        "button",
        { name: /국제시장.*댓글 1/ },
      ),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "지도 보기" }));
    await userEvent.click(screen.getByRole("button", { name: "숙소" }));
    await userEvent.click(
      screen.getByRole("button", { name: "바다 호텔 댓글 1 새 댓글 있음" }),
    );
    expect(card().getByText("둘")).toBeTruthy();
  });
});

describe("댓글에서 부르기(결정 0075)", () => {
  const menu = () => card().queryByRole("listbox", { name: "부를 사람" });

  it("@를 치면 나와 내보낸 사람을 뺀 참여자를 띄우고, 키보드로 고르면 id로 쓴다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    await show(doc);
    await openCard("국제시장");
    await userEvent.type(input(), "@");
    expect(input().getAttribute("aria-controls")).toBe(menu()!.id);
    expect(
      within(menu()!)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["진진수"]);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(input().value).toBe("@진수 ");
    expect(menu()).toBeNull();
    await userEvent.type(input(), "봐줘{Enter}");
    expect(textsOf(doc, ids[0]!)).toEqual(["<@p-owner> 봐줘"]);

    const mention = card().getByText("@진수");
    expect(mention.classList.contains("mention")).toBe(true);
    expect(mention.style.color).toBe("rgb(37, 99, 235)");
    expect(
      card().getByRole("button", { name: "민지의 댓글 지우기: @진수 봐줘" }),
    ).toBeTruthy();
  });

  it("이름을 쳐서 거르고 눌러서 고른다. Esc는 목록만 닫는다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    await show(doc);
    await openCard("국제시장");
    await userEvent.type(input(), "@없는");
    expect(menu()).toBeNull();
    await userEvent.clear(input());
    await userEvent.type(input(), "같이 @진");
    await userEvent.keyboard("{Escape}");
    expect(menu()).toBeNull();
    expect(card().getByLabelText("댓글 쓰기")).toBeTruthy();
    await userEvent.clear(input());
    await userEvent.type(input(), "@진");
    fireEvent.mouseDown(within(menu()!).getByRole("option", { name: /진수/ }));
    expect(input().value).toBe("@진수 ");
    expect(document.activeElement).toBe(input());
    // 고른 이름을 고치면 부르지 않는다. 고치는 동안 목록이 다시 뜬다.
    await userEvent.type(input(), "{Backspace}{Backspace}");
    expect(menu()).not.toBeNull();
    await userEvent.keyboard("{Escape}{Enter}");
    expect(textsOf(doc, ids[0]!)).toEqual(["@진"]);
  });

  it("손으로 친 @이름은 부르지 않는다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    await show(doc);
    await openCard("국제시장");
    await userEvent.type(input(), "@진수");
    await userEvent.keyboard("{Escape}");
    await userEvent.type(input(), " 안녕{Enter}");
    expect(textsOf(doc, ids[0]!)).toEqual(["@진수 안녕"]);
  });

  it("내보낸 사람과 모르는 사람은 회색 이름으로 보인다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    say(doc, ids[0]!, "p-owner", "<@p-gone> <@p-who> 어디 갔지");
    await show(doc);
    await openCard("국제시장");
    const gone = card().getByText("@준호");
    expect(gone.className).toBe("mention gone");
    expect(gone.style.color).toBe("");
    expect(card().getByText("@알 수 없는 사람").className).toBe("mention gone");
  });

  it("쓰다 만 부름은 카드를 닫았다 열어도 같은 사람을 부른다", async () => {
    const { doc, ids } = docWithPins("국제시장");
    await show(doc);
    await openCard("국제시장");
    await userEvent.type(input(), "@");
    await userEvent.keyboard("{Enter}");
    await userEvent.type(input(), "여기");
    await userEvent.click(card().getByRole("button", { name: "닫기" }));
    await openCard("국제시장");
    expect(input().value).toBe("@진수 여기");
    await userEvent.type(input(), "{Enter}");
    expect(textsOf(doc, ids[0]!)).toEqual(["<@p-owner> 여기"]);
  });
});
