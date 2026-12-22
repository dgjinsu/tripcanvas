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
import { StrictMode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seoulJpeg } from "../test/exifJpeg";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch, problem } from "../test/helpers";
import { renderApp } from "../test/renderApp";
import { MOBILE_QUERY } from "../tripMap/mobileSheet";
import { DemoPage } from "./DemoPage";

// 견본 여행(결정 0068). 이 화면은 어디에도 요청을 보내지 않고 아무것도 남기지 않는다.
// jsdom에는 scrollIntoView가 없다.
Element.prototype.scrollIntoView = () => undefined;

const asked: string[] = [];
const record = (what: string) =>
  vi.fn((url: unknown) => {
    asked.push(`${what} ${String(url)}`);
    throw new Error(`견본에서 바깥을 불렀다: ${what}`);
  });

let saved: Record<string, string>;
beforeEach(() => {
  asked.length = 0;
  saved = {};
  vi.stubGlobal("fetch", record("fetch"));
  vi.stubGlobal("WebSocket", record("WebSocket"));
  vi.stubGlobal("XMLHttpRequest", record("XMLHttpRequest"));
  vi.stubGlobal("indexedDB", { open: record("indexedDB") });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation((key, value) => {
    saved[key] = value;
  });
});

afterEach(() => {
  cleanup();
  expect(asked).toEqual([]);
  expect(saved).toEqual({});
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function open({ phone = false } = {}) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phone && query === MOBILE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const loader = fakeMapLoader();
  // 개발 때처럼 두 번 열고 한 번 닫아도 괜찮아야 한다.
  const view = render(
    <StrictMode>
      <MemoryRouter>
        <DemoPage loadMap={loader} />
      </MemoryRouter>
    </StrictMode>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  return view;
}

const click = (name: string | RegExp) =>
  userEvent.click(screen.getByRole("button", { name }));
const lodgingPanel = () => screen.getByRole("region", { name: /숙소 후보/ });

describe("견본 여행", () => {
  it("저장되지 않는다고 알리고 내 여행으로 만드는 단추를 둔다", async () => {
    await open();
    expect(
      screen.getByText("견본 여행이에요. 바꿔도 저장되지 않아요."),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "내 여행으로 만들기" }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "부산 2박 3일" })).toBeTruthy();
  });

  it("내 여행으로 만들기는 카카오로 시작할 때만 해 본 것을 이 기기에 담는다 (결정 0102)", async () => {
    await open();
    await userEvent.type(screen.getByRole("searchbox"), "태종대");
    await userEvent.click(
      await screen.findByRole("button", { name: /태종대 추가/ }),
    );
    await click("내 여행으로 만들기");
    const dialog = screen.getByRole("dialog", { name: "내 여행으로 만들기" });
    expect(dialog.textContent).toContain(
      "견본 친구의 표와 댓글은 옮기지 않아요.",
    );
    expect(
      within(dialog)
        .getByRole("link", { name: "빈 여행으로 시작하기" })
        .getAttribute("href"),
    ).toBe("/");
    // 여는 것만으로는 담지 않는다.
    expect(saved).toEqual({});

    const login = within(dialog).getByRole("link", {
      name: "카카오로 시작하기",
    });
    expect(login.getAttribute("href")).toBe("/oauth2/authorization/kakao");
    // jsdom은 다른 주소로 옮기지 못한다. 담는 것까지만 본다.
    const stay = (event: Event) => event.preventDefault();
    document.addEventListener("click", stay);
    await userEvent.click(login);
    document.removeEventListener("click", stay);

    expect(Object.keys(saved)).toEqual(["tripcanvas.demoImport"]);
    const kept = JSON.parse(saved["tripcanvas.demoImport"] ?? "{}") as {
      trip: { title: string };
      me: string;
      places: Record<string, unknown>;
    };
    expect(kept.trip.title).toBe("부산 2박 3일");
    expect(kept.me).toBe("demo-me");
    expect(kept.places["demo-태종대"]).toEqual({
      name: "태종대",
      lat: 35.0516,
      lng: 129.0872,
    });
    saved = {};
  });

  it("이 기기에 담지 못하면 알리고 떠나지 않는다", async () => {
    await open();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    await click("내 여행으로 만들기");
    const dialog = screen.getByRole("dialog", { name: "내 여행으로 만들기" });
    const login = within(dialog).getByRole("link", {
      name: "카카오로 시작하기",
    });
    let left = true;
    const check = (event: Event) => {
      left = !event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener("click", check);
    await userEvent.click(login);
    document.removeEventListener("click", check);
    expect(left).toBe(false);
    expect(within(dialog).getByText(/이 기기에 담지 못했어요/)).toBeTruthy();
  });

  it("숙소를 비교하고 투표해서 묵을 밤까지 확정한다", async () => {
    await open();
    await click("숙소");
    expect(screen.getByText("동점이에요")).toBeTruthy();
    expect(await screen.findByText("광안역 2호선")).toBeTruthy();
    await click(/광안리 달빛창가 스테이에 투표/);
    expect(
      screen.getByText("광안리 달빛창가 스테이가 3표로 1등이에요"),
    ).toBeTruthy();
    await click("이 숙소로 확정");
    await userEvent.click(
      within(screen.getByRole("group", { name: /묵을 밤/ })).getByRole(
        "button",
        { name: "확정" },
      ),
    );
    expect(
      within(lodgingPanel()).queryByText("아직 정하지 않았어요"),
    ).toBeNull();
  });

  it("검색은 견본 장소에서 찾아 넣는다", async () => {
    await open();
    await userEvent.type(screen.getByRole("searchbox"), "태종대");
    await userEvent.click(
      await screen.findByRole("button", { name: /태종대 추가/ }),
    );
    expect(screen.getByText(/견본에서는 태종대/)).toBeTruthy();
    const card = await screen.findByRole("group", { name: "핀 카드" });
    expect(within(card).getByRole("heading", { name: "태종대" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: /페이지/ })).toBeNull();
  });

  it("글 붙여넣기는 쓸 수 없다고 알리고, 사진으로는 후보를 넣는다", async () => {
    await open();
    await click("붙여넣기");
    const panel = screen.getByRole("region", { name: "후보 모으기" });
    expect(
      within(panel).getByText(/붙여넣기는 견본에서 쓸 수 없어요/),
    ).toBeTruthy();
    expect(within(panel).queryByRole("textbox")).toBeNull();

    const photo = new File([seoulJpeg()], "seoul.jpg", { type: "image/jpeg" });
    fireEvent.change(within(panel).getByLabelText("사진 파일"), {
      target: { files: [photo] },
    });
    const list = await within(panel).findByRole("list", {
      name: "사진에서 찾은 곳",
    });
    expect(within(list).getByText("1번째 곳 · 사진 1장")).toBeTruthy();
    expect(
      await within(list).findByText("견본에서는 주소를 찾지 않아요"),
    ).toBeTruthy();
    await userEvent.type(
      within(list).getByRole("textbox", { name: "1번째 곳 이름" }),
      "시청 앞",
    );
    await click("1곳을 후보에 추가");
    expect(within(panel).getByText("1곳을 넣었어요.")).toBeTruthy();
    await click("1번째 곳 보기");
    const card = await screen.findByRole("group", { name: "핀 카드" });
    expect(within(card).getByRole("heading", { name: "시청 앞" })).toBeTruthy();
  });

  it("서버가 있어야 하는 단추는 없다", async () => {
    await open();
    for (const day of ["Day 1", "Day 2", "Day 3"]) {
      fireEvent.click(screen.getByRole("tab", { name: day }));
      expect(screen.getByRole("list", { name: `${day} 동선` })).toBeTruthy();
      // 카카오 길찾기를 부르는 단추만 없다. 사람이 적는 구간 시간은 문서에만 쓴다(결정 0104).
      expect(
        screen.queryByRole("button", { name: /이동 시간 보기/ }),
      ).toBeNull();
      expect(screen.queryByRole("group", { name: /이동 방법/ })).toBeNull();
      expect(
        screen.getAllByRole("button", { name: /까지 이동 시간 적기$/ }).length,
      ).toBeGreaterThan(0);
    }
    expect(screen.queryByRole("button", { name: /설정|공유|초대/ })).toBeNull();
    await click("참여자");
    expect(screen.getAllByText("민지(견본)").length).toBeGreaterThan(0);
    // 여행 머리의 `내보내기`는 일정을 파일로 만드는 단추라 견본에도 있다.
    const people = screen.getByRole("dialog");
    expect(
      within(people).queryByRole("button", {
        name: /복사|새로|내보내기|나가기/,
      }),
    ).toBeNull();
  });

  it("핀 카드, 댓글, 정할 것, 준비물, 보드도 조용하다", async () => {
    await open();
    await userEvent.click(
      within(screen.getByRole("list", { name: "Day 1 동선" })).getByText(
        "감천문화마을",
      ),
    );
    const card = await screen.findByRole("group", { name: "핀 카드" });
    expect(within(card).queryByRole("button", { name: /페이지/ })).toBeNull();
    await userEvent.type(
      within(card).getByPlaceholderText(/주차/),
      "계단 조심",
    );
    await userEvent.click(within(card).getByRole("button", { name: "남기기" }));
    expect(await within(card).findByText("계단 조심")).toBeTruthy();
    await click(/^정할 것/);
    expect(screen.getByText("3개가 남았어요.")).toBeTruthy();
    await click("준비물");
    expect(screen.getByText("돗자리")).toBeTruthy();
    await click(/^새 소식/);
    await click("지운 장소 보기");
    await click("이기대공원 되살리기");
    expect(screen.getByText("이기대공원을 되살렸어요.")).toBeTruthy();
    await click("보드 보기");
    expect(screen.getByRole("button", { name: "지도 보기" })).toBeTruthy();
  });

  it("여행 기록은 사진과 링크 없이 미리 보기만 한다", async () => {
    await open();
    await click("여행 기록");
    const dialog = screen.getByRole("dialog", { name: "여행 기록" });
    expect(
      within(dialog).getByText(/견본 여행은 링크를 만들지 않아요/),
    ).toBeTruthy();
    expect(
      within(dialog).getByText("견본 여행에는 사진이 없어요."),
    ).toBeTruthy();
    expect(
      within(dialog).queryByRole("button", { name: "링크 만들기" }),
    ).toBeNull();
    expect(within(dialog).getAllByText("감천문화마을").length).toBeGreaterThan(
      0,
    );
  });

  it("휴대폰에서도 열린다", async () => {
    await open({ phone: true });
    await click("숙소");
    expect(screen.getByText("동점이에요")).toBeTruthy();
  });

  it("다시 열면 처음 견본으로 돌아간다", async () => {
    const first = await open();
    await click("숙소");
    await click(/광안리 달빛창가 스테이에 투표/);
    expect(screen.queryByText("동점이에요")).toBeNull();
    first.unmount();
    await open();
    await click("숙소");
    expect(screen.getByText("동점이에요")).toBeTruthy();
  });
});

describe("첫 화면의 견본 여행 단추", () => {
  it("로그인하지 않은 사람이 눌러 견본으로 간다", async () => {
    const { fetch } = fakeFetch({
      "GET /api/me": problem(401, "UNAUTHORIZED"),
    });
    vi.stubGlobal("fetch", fetch);
    renderApp("/");
    const link = await screen.findByRole("link", {
      name: "견본 여행 둘러보기",
    });
    vi.stubGlobal("fetch", record("fetch"));
    await userEvent.click(link);
    expect(screen.getByTestId("location").textContent).toBe("/demo");
    expect(screen.getByText(/견본 여행이에요/)).toBeTruthy();
  });
});
