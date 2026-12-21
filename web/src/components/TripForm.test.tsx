// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { TripForm } from "./TripForm";

afterEach(cleanup);

it("틀린 칸이 있으면 보내지 않고 화면에 놓인 순서로 첫 칸에 초점을 둔다", async () => {
  const submit = vi.fn(() => Promise.resolve());
  render(
    <TripForm
      heading="여행"
      initial={{
        title: "부산",
        startDate: "",
        endDate: "",
        region: "",
        country: "KR",
      }}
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

it("시작 날짜를 고르면 끝 날짜가 따라오고, 고른 끝 날짜는 지킨다", () => {
  render(
    <TripForm
      heading="여행"
      initial={{
        title: "",
        startDate: "",
        endDate: "",
        region: "",
        country: "KR",
      }}
      submitLabel="만들기"
      sendingLabel="만드는 중이에요"
      errorContext="trip"
      canCancel={false}
      onCancel={() => undefined}
      submit={() => Promise.resolve()}
      autoFocus
    />,
  );
  expect(document.activeElement).toBe(screen.getByLabelText("제목"));
  const start = screen.getByLabelText("시작 날짜");
  const end = screen.getByLabelText<HTMLInputElement>("끝 날짜");
  fireEvent.change(start, { target: { value: "2027-03-14" } });
  expect(end.value).toBe("2027-03-15");
  fireEvent.change(end, { target: { value: "2027-03-16" } });
  fireEvent.change(start, { target: { value: "2027-03-13" } });
  expect(end.value).toBe("2027-03-16");
});

it("나라를 고르면 보낼 값에 나라 코드가 들어가고 지역 예시가 바뀐다(결정 0088)", async () => {
  const submit = vi.fn(() => Promise.resolve());
  render(
    <TripForm
      heading="여행"
      initial={{
        title: "오사카",
        startDate: "2027-03-14",
        endDate: "2027-03-16",
        region: "",
        country: "KR",
      }}
      submitLabel="만들기"
      sendingLabel="만드는 중이에요"
      errorContext="trip"
      canCancel={false}
      onCancel={() => undefined}
      submit={submit}
    />,
  );
  const country = screen.getByLabelText<HTMLSelectElement>("나라");
  expect(country.value).toBe("KR");
  expect(screen.getByLabelText("지역")).toHaveProperty(
    "placeholder",
    "예: 부산",
  );
  await userEvent.selectOptions(country, "JP");
  expect(screen.getByLabelText("지역")).toHaveProperty(
    "placeholder",
    "예: Osaka",
  );
  await userEvent.type(screen.getByLabelText("지역"), "Osaka");
  await userEvent.click(screen.getByRole("button", { name: "만들기" }));
  expect(submit).toHaveBeenCalledWith(
    expect.objectContaining({ country: "JP", region: "Osaka" }),
  );
});
