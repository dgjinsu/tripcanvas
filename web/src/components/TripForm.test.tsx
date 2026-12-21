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
        timeZone: "",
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
        timeZone: "",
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
        timeZone: "",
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
    expect.objectContaining({ country: "JP", region: "Osaka", timeZone: "" }),
  );
  // 일본은 시간대가 하나라 고르는 칸이 없다.
  expect(screen.queryByLabelText("시간대")).toBeNull();
});

it("시간대가 여럿인 나라는 지역으로 짐작한 시간대를 보여 주고, 고르면 그 값을 보낸다(결정 0095)", async () => {
  const submit = vi.fn(() => Promise.resolve());
  render(
    <TripForm
      heading="여행"
      initial={{
        title: "미국",
        startDate: "2027-03-14",
        endDate: "2027-03-16",
        region: "",
        country: "KR",
        timeZone: "",
      }}
      submitLabel="만들기"
      sendingLabel="만드는 중이에요"
      errorContext="trip"
      canCancel={false}
      onCancel={() => undefined}
      submit={submit}
    />,
  );
  expect(screen.queryByLabelText("시간대")).toBeNull();
  await userEvent.selectOptions(screen.getByLabelText("나라"), "US");
  const zone = screen.getByLabelText<HTMLSelectElement>("시간대");
  expect(zone.value).toBe("America/Los_Angeles");
  await userEvent.type(screen.getByLabelText("지역"), "New York");
  expect(zone.value).toBe("America/New_York");
  expect(screen.getByText(/지역으로 골랐어요/)).toBeTruthy();
  // 고르지 않고 보내면 빈 값이다. 서버에는 고르지 않은 것으로 남고 지역으로 짐작한다.
  await userEvent.click(screen.getByRole("button", { name: "만들기" }));
  expect(submit).toHaveBeenLastCalledWith(
    expect.objectContaining({ country: "US", timeZone: "" }),
  );
  await userEvent.selectOptions(zone, "Pacific/Honolulu");
  await userEvent.clear(screen.getByLabelText("지역"));
  await userEvent.type(screen.getByLabelText("지역"), "Chicago");
  // 고른 뒤에는 지역을 고쳐도 따라가지 않는다.
  expect(zone.value).toBe("Pacific/Honolulu");
  await userEvent.click(screen.getByRole("button", { name: "만들기" }));
  expect(submit).toHaveBeenLastCalledWith(
    expect.objectContaining({ timeZone: "Pacific/Honolulu" }),
  );
  // 나라를 바꾸면 고른 시간대를 비운다.
  await userEvent.selectOptions(screen.getByLabelText("나라"), "AU");
  expect(screen.getByLabelText<HTMLSelectElement>("시간대").value).toBe(
    "Australia/Sydney",
  );
});
