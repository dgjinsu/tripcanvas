// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderApp } from "../test/renderApp";
import { HelpPage } from "./HelpPage";
import { HELP_TOPICS } from "./helpTopics";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("도움말 (W08)", () => {
  it("로그인 없이 서버를 부르지 않고 주제와 질문을 모두 보여 준다", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    renderApp("/help");
    expect(
      screen.getByRole("heading", { name: "무엇을 도와드릴까요?" }),
    ).toBeTruthy();
    for (const topic of HELP_TOPICS) {
      const section = screen.getByRole("region", { name: topic.title });
      expect(within(section).getAllByRole("group")).toHaveLength(
        topic.items.length,
      );
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("검색하면 맞는 질문만 펼쳐 보여 주고, 없으면 알린다", async () => {
    renderApp("/help");
    const search = screen.getByRole("searchbox", { name: "도움말 검색" });
    await userEvent.type(search, "동선순서");
    expect(screen.getByText("질문 1개를 찾았어요.").getAttribute("role")).toBe(
      "status",
    );
    const question = screen.getByText("동선 순서는 어떻게 바꾸나요?");
    expect(question.closest("details")?.open).toBe(true);
    expect(screen.queryByRole("heading", { name: "주제별로 보기" })).toBeNull();

    await userEvent.clear(search);
    await userEvent.type(search, "영수증");
    expect(screen.getByText(/맞는 질문이 없어요/)).toBeTruthy();
  });

  it("많이 찾는 말을 누르면 그 말로 찾고, 다시 누르면 지운다", async () => {
    renderApp("/help");
    const chip = screen.getByRole("button", { name: "확정 되돌리기" });
    await userEvent.click(chip);
    expect(
      screen.getByRole<HTMLInputElement>("searchbox", { name: "도움말 검색" })
        .value,
    ).toBe("확정 되돌리기");
    expect(
      screen.getByText("확정을 잘못 눌렀어요. 되돌릴 수 있나요?"),
    ).toBeTruthy();
    await userEvent.click(chip);
    expect(screen.getByRole("heading", { name: "주제별로 보기" })).toBeTruthy();
  });

  it("문의 메일이 있을 때만 메일 단추를 둔다", () => {
    render(
      <MemoryRouter>
        <HelpPage info={{ operator: null, email: null, hosting: null }} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("link", { name: "메일 보내기" })).toBeNull();
    cleanup();

    render(
      <MemoryRouter>
        <HelpPage
          info={{ operator: null, email: "hello@example.com", hosting: null }}
        />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("link", { name: "메일 보내기" }).getAttribute("href"),
    ).toBe("mailto:hello@example.com");
  });
});
