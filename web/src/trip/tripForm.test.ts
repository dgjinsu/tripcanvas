import { describe, expect, it } from "vitest";
import {
  chosenZone,
  mergeTripEdit,
  nicknameError,
  sameTripValues,
  validateTripForm,
  followStart,
} from "./tripForm";

const good = {
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "부산",
  country: "KR",
  timeZone: "",
};

describe("validateTripForm", () => {
  it("규칙에 맞으면 앞뒤 공백을 지운 값을 돌려준다", () => {
    expect(
      validateTripForm({ ...good, title: "  부산 2박 3일 ", region: " 부산 " }),
    ).toEqual({
      ok: true,
      value: good,
    });
  });

  it("비어 있는 칸마다 안내한다", () => {
    expect(
      validateTripForm({
        title: "  ",
        startDate: "",
        endDate: "",
        region: "",
        country: "",
        timeZone: "",
      }),
    ).toEqual({
      ok: false,
      errors: {
        title: "제목을 넣어 주세요.",
        region: "지역을 넣어 주세요.",
        country: "나라를 골라 주세요.",
        startDate: "시작 날짜를 골라 주세요.",
        endDate: "끝 날짜를 골라 주세요.",
      },
    });
  });

  it("제목은 100자, 지역은 50자까지다", () => {
    expect(validateTripForm({ ...good, title: "가".repeat(100) }).ok).toBe(
      true,
    );
    expect(validateTripForm({ ...good, title: "가".repeat(101) })).toEqual({
      ok: false,
      errors: { title: "제목은 100자까지 쓸 수 있어요." },
    });
    expect(validateTripForm({ ...good, region: "가".repeat(51) })).toEqual({
      ok: false,
      errors: { region: "지역은 50자까지 쓸 수 있어요." },
    });
  });

  it("끝 날짜는 시작 날짜와 같거나 뒤여야 한다", () => {
    expect(validateTripForm({ ...good, endDate: "2027-03-14" }).ok).toBe(true);
    expect(validateTripForm({ ...good, endDate: "2027-03-13" })).toEqual({
      ok: false,
      errors: { endDate: "끝 날짜는 시작 날짜와 같거나 뒤여야 해요." },
    });
  });

  it("기간은 Day 30개까지다", () => {
    expect(
      validateTripForm({
        ...good,
        startDate: "2027-03-01",
        endDate: "2027-03-30",
      }).ok,
    ).toBe(true);
    expect(
      validateTripForm({
        ...good,
        startDate: "2027-03-01",
        endDate: "2027-03-31",
      }),
    ).toEqual({
      ok: false,
      errors: { endDate: "기간은 30일까지 정할 수 있어요." },
    });
  });
});

describe("nicknameError", () => {
  it("1~30자면 통과한다", () => {
    expect(nicknameError(" 준호 ")).toBeNull();
    expect(nicknameError("가".repeat(30))).toBeNull();
  });

  it("비었거나 30자를 넘으면 안내한다", () => {
    expect(nicknameError("   ")).toBe("이름을 넣어 주세요.");
    expect(nicknameError("가".repeat(31))).toBe(
      "이름은 30자까지 쓸 수 있어요.",
    );
  });
});

describe("mergeTripEdit", () => {
  const opened = {
    title: "부산 2박 3일",
    startDate: "2027-03-14",
    endDate: "2027-03-16",
    region: "부산",
    country: "KR",
    timeZone: "",
  };

  it("남이 바꾼 칸은 지금 값을, 내가 바꾼 칸은 내 값을 쓴다", () => {
    const current = { ...opened, title: "부산 여행" };
    const edited = { ...opened, endDate: "2027-03-17" };
    expect(mergeTripEdit(opened, edited, current)).toEqual({
      ...opened,
      title: "부산 여행",
      endDate: "2027-03-17",
    });
  });

  it("기간은 시작과 끝을 한 묶음으로 본다", () => {
    const current = {
      ...opened,
      startDate: "2027-03-10",
      endDate: "2027-03-12",
    };
    const edited = { ...opened, endDate: "2027-03-15" };
    expect(mergeTripEdit(opened, edited, current)).toMatchObject({
      startDate: "2027-03-14",
      endDate: "2027-03-15",
    });
    expect(
      mergeTripEdit(opened, { ...opened, title: "새 제목" }, current),
    ).toMatchObject({ title: "새 제목", startDate: "2027-03-10" });
  });

  it("같은 값인지 본다", () => {
    expect(sameTripValues(opened, { ...opened })).toBe(true);
    expect(sameTripValues(opened, { ...opened, region: "해운대" })).toBe(false);
    expect(sameTripValues(opened, { ...opened, country: "JP" })).toBe(false);
  });

  it("나라도 내가 바꿨을 때만 내 값을 쓴다", () => {
    const current = { ...opened, country: "JP" };
    expect(mergeTripEdit(opened, { ...opened }, current).country).toBe("JP");
    expect(
      mergeTripEdit(opened, { ...opened, country: "VN" }, current).country,
    ).toBe("VN");
  });

  it("모르는 나라 코드는 받지 않는다", () => {
    expect(validateTripForm({ ...opened, country: "XX" })).toEqual({
      ok: false,
      errors: { country: "나라를 골라 주세요." },
    });
    expect(validateTripForm({ ...opened, country: "JP" }).ok).toBe(true);
  });

  it("시간대는 그 나라에서 고를 수 있는 것만 받는다. 빈 글은 고르지 않은 것이다", () => {
    const us = { ...opened, country: "US", region: "New York" };
    expect(validateTripForm(us).ok).toBe(true);
    expect(
      validateTripForm({ ...us, timeZone: "America/Chicago" }),
    ).toMatchObject({ ok: true, value: { timeZone: "America/Chicago" } });
    expect(validateTripForm({ ...us, timeZone: "Europe/Paris" })).toEqual({
      ok: false,
      errors: { timeZone: "시간대를 골라 주세요." },
    });
    // 시간대가 하나인 나라는 고르지 않는다.
    expect(
      validateTripForm({ ...opened, country: "FR", timeZone: "Europe/Paris" })
        .ok,
    ).toBe(true);
    expect(
      validateTripForm({ ...opened, country: "FR", timeZone: "Asia/Seoul" }).ok,
    ).toBe(false);
  });

  it("시간대도 내가 바꿨을 때만 내 값을 쓴다. 섞여 다른 나라의 것이 되면 비운다", () => {
    const us = {
      ...opened,
      country: "US",
      region: "Los Angeles",
      timeZone: "America/Los_Angeles",
    };
    const current = { ...us, timeZone: "America/New_York" };
    expect(mergeTripEdit(us, { ...us }, current).timeZone).toBe(
      "America/New_York",
    );
    expect(
      mergeTripEdit(us, { ...us, timeZone: "Pacific/Honolulu" }, current)
        .timeZone,
    ).toBe("Pacific/Honolulu");
    // 남이 나라를 일본으로 바꿨는데 나는 미국 시간대만 바꿨다.
    const japan = { ...us, country: "JP", region: "Osaka", timeZone: "" };
    expect(
      mergeTripEdit(us, { ...us, timeZone: "Pacific/Honolulu" }, japan),
    ).toMatchObject({ country: "JP", timeZone: "" });
    expect(sameTripValues(us, current)).toBe(false);
  });

  it("여행에서 고른 시간대는 그 나라 것일 때만 읽는다", () => {
    expect(chosenZone({ country: "US", timeZone: "America/Denver" })).toBe(
      "America/Denver",
    );
    expect(chosenZone({ country: "US", timeZone: null })).toBe("");
    expect(chosenZone({ country: "JP", timeZone: "America/Denver" })).toBe("");
    expect(chosenZone({})).toBe("");
  });
});

describe("시작 날짜를 따라가는 끝 날짜", () => {
  const values = {
    title: "",
    region: "",
    startDate: "",
    endDate: "",
    country: "KR",
    timeZone: "",
  };

  it("끝 날짜를 고르기 전에는 다음 날이다", () => {
    const first = followStart(values, "2027-02-28", false);
    expect(first.endDate).toBe("2027-03-01");
    expect(followStart(first, "2027-02-10", false).endDate).toBe("2027-02-11");
  });

  it("고른 뒤에는 끝이 앞설 때만 날 수를 지켜 옮긴다", () => {
    const trip = { ...values, startDate: "2027-03-14", endDate: "2027-03-16" };
    expect(followStart(trip, "2027-03-13", true).endDate).toBe("2027-03-16");
    expect(followStart(trip, "2027-04-01", true).endDate).toBe("2027-04-03");
  });

  it("치는 중이거나 지운 날짜에는 끝 날짜를 건드리지 않는다", () => {
    const trip = { ...values, startDate: "2027-03-14", endDate: "2027-03-16" };
    expect(followStart(trip, "", true).endDate).toBe("2027-03-16");
    const typing = followStart(trip, "0203-04-01", true);
    expect(followStart(typing, "2030-04-01", true).endDate).toBe("2027-03-16");
  });
});
