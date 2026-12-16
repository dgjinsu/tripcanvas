// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type { PinPage } from "../pinPage/PinPage";
import { PinPageLoader } from "./PinPageLoader";

// 핀 페이지 코드를 받지 못해도 여행 화면은 남아야 한다.

type Props = ComponentProps<typeof PinPage>;

const onClose = vi.fn();
const props = { onClose } as unknown as Props;
const Page = (() => <p>페이지가 떴어요</p>) as unknown as typeof PinPage;

beforeEach(() => {
  // React가 잡은 오류를 콘솔에 남긴다.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  onClose.mockClear();
});

describe("PinPageLoader", () => {
  it("코드를 받지 못하면 패널 안에서 알리고, 다시 시도하면 새로 받는다", async () => {
    const load = vi
      .fn<() => Promise<{ default: typeof PinPage }>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ default: Page });
    render(
      <>
        <p>지도</p>
        <PinPageLoader {...props} load={load} />
      </>,
    );
    expect(screen.getByRole("status").textContent).toContain("불러오는 중");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "페이지를 불러오지 못했어요.",
    );
    expect(screen.getByText("지도")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("페이지가 떴어요")).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("그리다 멈춰도 닫을 수 있다", async () => {
    const Broken = (() => {
      throw new Error("편집기 오류");
    }) as unknown as typeof PinPage;
    render(
      <PinPageLoader
        {...props}
        load={() => Promise.resolve({ default: Broken })}
      />,
    );
    await userEvent.click(await screen.findByRole("button", { name: "닫기" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
