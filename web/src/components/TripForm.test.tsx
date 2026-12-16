// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { TripForm } from "./TripForm";

afterEach(cleanup);

it("틀린 칸이 있으면 보내지 않고 화면에 놓인 순서로 첫 칸에 초점을 둔다", async () => {
  const submit = vi.fn(() => Promise.resolve());
  render(
    <TripForm
      heading="여행"
      initial={{ title: "부산", startDate: "", endDate: "", region: "" }}
      submitLabel="만들기"
      sendingLabel="만드는 중이에요"
      errorContext="trip"
      canCancel={false}
      onCancel={() => undefined}
      submit={submit}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "만들기" }));
  expect(document.activeElement).toBe(screen.getByLabelText("시작 날짜"));
  expect(submit).not.toHaveBeenCalled();
});
