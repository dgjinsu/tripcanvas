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
import { DemoPage } from "../demo/DemoPage";
import { axeViolations } from "../test/axe";
import { fakeMapLoader } from "../test/fakeMapView";
import { MOBILE_QUERY } from "./mobileSheet";

// 여행 지도 화면의 접근성 자동 점검(결정 0111). 견본 여행으로 핀, 표, 숙소, 가계부, 준비물이 다 든 화면을 띄운다.
// 지도는 가짜다. 가짜 지도도 핀과 묶음을 진짜처럼 지도 칸 안에 단추로 단다.
// 대비는 jsdom이 그리지 않아 브라우저 E2E(e2e/a11y.e2e.ts)가 본다.

// jsdom에는 scrollIntoView가 없다.
Element.prototype.scrollIntoView = () => undefined;

afterEach(() => {
  cleanup();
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
  render(
    <MemoryRouter>
      <DemoPage loadMap={loader} />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
}

const button = (name: string | RegExp) =>
  screen.getAllByRole("button", { name })[0]!;

/** 툴바 단추로 패널을 열어 점검하고 다시 눌러 닫는다 */
async function checkPanel(opener: string | RegExp, panel: string) {
  await userEvent.click(button(opener));
  await screen.findByRole("group", { name: panel });
  expect(await axeViolations()).toEqual([]);
  await userEvent.click(button(opener));
}

describe("접근성: 여행 지도 화면 (결정 0111)", () => {
  it("넓은 화면의 지도, 탭, 핀 카드", async () => {
    await open();
    expect(await axeViolations()).toEqual([]);

    await userEvent.click(screen.getByRole("tab", { name: /^후보/ }));
    expect(await axeViolations()).toEqual([]);

    const card = screen.getByRole("region", { name: "일정" });
    await userEvent.click(
      within(card).getAllByRole("button", { name: /다대포해수욕장/ })[0]!,
    );
    await screen.findByRole("group", { name: "핀 카드" });
    expect(await axeViolations()).toEqual([]);
  });

  it("넓은 화면의 패널과 보드", async () => {
    await open();
    await checkPanel("숙소", "숙소 비교");
    await checkPanel("가계부", "공동 가계부");
    await checkPanel("준비물", "준비물 목록");
    await checkPanel(/^정할 것/, "정할 것 목록");
    await checkPanel(/^새 소식/, "새 소식");

    await userEvent.click(button("보드 보기"));
    await screen.findByRole("region", { name: "보드" });
    // 보드를 보는 동안 일정 카드는 CSS가 숨긴다(board.css). 숨기지 않으면 같은 이름의 Day 구역이 둘이다.
    expect(await axeViolations([".trip-card"])).toEqual([]);
  });

  it("다이얼로그", async () => {
    await open();
    for (const opener of [
      "일정 내보내기",
      "여행 기록",
      "참여자",
      "단축키 보기",
    ]) {
      await userEvent.click(button(opener));
      await screen.findByRole("dialog");
      expect(await axeViolations()).toEqual([]);
      await userEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "닫기",
        }),
      );
    }
  });

  it("휴대폰의 시트와 패널", async () => {
    await open({ phone: true });
    expect(await axeViolations()).toEqual([]);
    await checkPanel("가계부", "공동 가계부");
    await checkPanel("준비물", "준비물 목록");
  });
});
