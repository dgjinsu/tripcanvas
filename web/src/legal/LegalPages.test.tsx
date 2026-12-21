// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp } from "../test/renderApp";
import { LocationProbe } from "../test/LocationProbe";
import { PrivacyPage } from "./PrivacyPage";
import type { SiteInfo } from "./siteInfo";
import { TermsPage } from "./TermsPage";

const EMPTY: SiteInfo = { operator: null, email: null, hosting: null };
const FILLED: SiteInfo = {
  operator: "김여행",
  email: "hello@example.com",
  hosting: "어느 클라우드 (서울)",
};

function renderPage(page: ReactNode, path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      {page}
      <LocationProbe />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("약관과 정책 (W09)", () => {
  it("로그인 없이 서버를 부르지 않고 열린다", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    renderApp("/terms");
    expect(screen.getByRole("heading", { name: "이용약관" })).toBeTruthy();
    expect(screen.getByText(/^시행일 /)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("탭으로 이용약관과 개인정보 처리방침을 오간다", async () => {
    vi.stubGlobal("scrollTo", vi.fn());
    renderApp("/terms");
    const tabs = screen.getByRole("navigation", { name: "약관 종류" });
    expect(
      within(tabs)
        .getByRole("link", { name: "이용약관" })
        .getAttribute("aria-current"),
    ).toBe("page");
    await userEvent.click(
      within(tabs).getByRole("link", { name: "개인정보 처리방침" }),
    );
    expect(screen.getByTestId("location").textContent).toBe("/privacy");
    expect(
      screen.getByRole("heading", { name: "개인정보 처리방침" }),
    ).toBeTruthy();
  });

  it("목차는 본문의 조로 간다", () => {
    renderPage(<PrivacyPage info={FILLED} />, "/privacy");
    const toc = screen.getByRole("navigation", {
      name: "개인정보 처리방침 목차",
    });
    for (const link of within(toc).getAllByRole("link")) {
      const id = link.getAttribute("href")?.slice(1) ?? "";
      expect(document.getElementById(id)?.textContent).toContain(
        link.textContent,
      );
    }
  });

  it("해외 여행의 지도와 검색 서비스를 맡기는 곳에 적는다", () => {
    renderPage(<PrivacyPage info={EMPTY} />, "/privacy");
    const vendors = screen.getByRole("table", {
      name: "바깥 서비스에 맡기는 일",
    });
    expect(
      within(vendors).getByRole("rowheader", { name: "OpenFreeMap" }),
    ).toBeTruthy();
    expect(
      within(vendors).getByRole("rowheader", { name: /^Photon/ }),
    ).toBeTruthy();
    expect(
      within(vendors).getByRole("rowheader", { name: /^Frankfurter/ }),
    ).toBeTruthy();
    expect(
      within(vendors).getByRole("rowheader", { name: /^Nominatim/ }),
    ).toBeTruthy();
    expect(
      screen.getByText(/여행 제목·기간·나라·지역, 넣은 장소/),
    ).toBeTruthy();
  });

  it("운영자 값이 없으면 그 줄을 숨긴다", () => {
    renderPage(<PrivacyPage info={EMPTY} />, "/privacy");
    expect(screen.queryByText(/개인정보 보호책임자/)).toBeNull();
    expect(screen.queryByText("서버 운영")).toBeNull();
    expect(screen.queryByRole("link", { name: "문의" })).toBeNull();
    cleanup();

    renderPage(<TermsPage info={EMPTY} />, "/terms");
    expect(screen.queryByText(/^운영자:/)).toBeNull();
    expect(screen.queryByText(/궁금한 점은 메일/)).toBeNull();
  });

  it("운영자 값이 있으면 이름, 메일, 호스팅 업체를 적는다", () => {
    renderPage(<PrivacyPage info={FILLED} />, "/privacy");
    const contact = screen.getByRole("region", {
      name: "10. 개인정보 보호책임자",
    });
    expect(within(contact).getByText("이름: 김여행")).toBeTruthy();
    expect(
      within(contact)
        .getByRole("link", { name: "hello@example.com" })
        .getAttribute("href"),
    ).toBe("mailto:hello@example.com");
    expect(
      screen.getByRole("rowheader", { name: "어느 클라우드 (서울)" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "문의" }).getAttribute("href"),
    ).toBe("mailto:hello@example.com");
    cleanup();

    renderPage(<TermsPage info={FILLED} />, "/terms");
    expect(screen.getByText("운영자: 김여행")).toBeTruthy();
  });
});
