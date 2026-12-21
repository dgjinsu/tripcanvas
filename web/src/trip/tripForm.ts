import { isCountryCode, tripCountry } from "./countries";
import { isZoneOf } from "./timeZones";
import { addDays, dayCount, parseDate } from "./days";

// 입력 규칙은 docs/architecture.md의 'API'와 같다. 서버도 같은 규칙으로 다시 본다.

export const TITLE_MAX = 100;
export const REGION_MAX = 50;
export const NICKNAME_MAX = 30;
/** 기간은 Day 30개까지다(결정 0014). 시작일과 끝일을 모두 센다. */
export const MAX_DAYS = 30;

export interface TripFormValues {
  title: string;
  startDate: string;
  endDate: string;
  region: string;
  /** 나라 코드(결정 0088). KR이면 국내다 */
  country: string;
  /**
   * 고른 시간대(결정 0095). 빈 글이면 고르지 않은 것이고 지역 글로 짐작한다.
   * 시간대가 여럿인 나라에서만 고른다. 나라를 바꾸면 비운다.
   */
  timeZone: string;
}

export type TripFormErrors = Partial<Record<keyof TripFormValues, string>>;

export type TripFormResult =
  { ok: true; value: TripFormValues } | { ok: false; errors: TripFormErrors };

export function validateTripForm(values: TripFormValues): TripFormResult {
  const title = values.title.trim();
  const region = values.region.trim();
  const errors: TripFormErrors = {};

  if (title.length === 0) {
    errors.title = "제목을 넣어 주세요.";
  } else if (title.length > TITLE_MAX) {
    errors.title = `제목은 ${TITLE_MAX}자까지 쓸 수 있어요.`;
  }

  if (region.length === 0) {
    errors.region = "지역을 넣어 주세요.";
  } else if (region.length > REGION_MAX) {
    errors.region = `지역은 ${REGION_MAX}자까지 쓸 수 있어요.`;
  }

  if (!isCountryCode(values.country)) {
    errors.country = "나라를 골라 주세요.";
  } else if (
    values.timeZone !== "" &&
    !isZoneOf(values.country, values.timeZone)
  ) {
    errors.timeZone = "시간대를 골라 주세요.";
  }

  const start = parseDate(values.startDate);
  const end = parseDate(values.endDate);
  if (start === null) {
    errors.startDate = "시작 날짜를 골라 주세요.";
  }
  if (end === null) {
    errors.endDate = "끝 날짜를 골라 주세요.";
  } else if (start !== null && end < start) {
    errors.endDate = "끝 날짜는 시작 날짜와 같거나 뒤여야 해요.";
  } else if (dayCount(values.startDate, values.endDate) > MAX_DAYS) {
    errors.endDate = `기간은 ${MAX_DAYS}일까지 정할 수 있어요.`;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      title,
      region,
      startDate: values.startDate,
      endDate: values.endDate,
      country: values.country,
      timeZone: values.timeZone,
    },
  };
}

/** 여행에서 고른 시간대. 고르지 않았거나 그 나라 것이 아니면 빈 글이다 */
export function chosenZone(trip: {
  country?: string | undefined;
  timeZone?: string | null | undefined;
}): string {
  return trip.timeZone && isZoneOf(tripCountry(trip), trip.timeZone)
    ? trip.timeZone
    : "";
}

/**
 * 시작 날짜를 고르면 끝 날짜가 따라온다. 사람이 끝 날짜를 고르기 전에는 다음 날로 둔다.
 * 고른 뒤에는 끝이 시작보다 앞설 때만 같은 날 수만큼 뒤로 옮긴다.
 */
export function followStart(
  values: TripFormValues,
  startDate: string,
  endChosen: boolean,
): TripFormValues {
  const next = { ...values, startDate };
  if (parseDate(startDate) === null) {
    return next;
  }
  if (!endChosen) {
    return { ...next, endDate: addDays(startDate, 1) };
  }
  if (dayCount(startDate, values.endDate) > 0) {
    return next;
  }
  const days = dayCount(values.startDate, values.endDate);
  // 날짜를 치는 동안에는 해가 0203 같은 중간 값이라 기간이 터무니없다. 그때는 끝 날짜를 건드리지 않는다.
  return days > 0 && days <= MAX_DAYS
    ? { ...next, endDate: addDays(startDate, days - 1) }
    : next;
}

/** 닉네임 규칙에 맞으면 null, 어긋나면 안내 문구다. */
export function nicknameError(nickname: string): string | null {
  const trimmed = nickname.trim();
  if (trimmed.length === 0) {
    return "이름을 넣어 주세요.";
  }
  if (trimmed.length > NICKNAME_MAX) {
    return `이름은 ${NICKNAME_MAX}자까지 쓸 수 있어요.`;
  }
  return null;
}

/**
 * 고치기 폼을 연 뒤 남이 여행을 고쳤을 때 보낼 값(결정 0033).
 * 내가 바꾼 칸만 내 값을 쓰고, 나머지는 지금 값을 쓴다. 남이 바꾼 칸을 연 때의 값으로 되돌리지 않는다.
 * 기간은 시작·끝을 한 묶음으로 본다. 섞으면 아무도 고르지 않은 기간이 된다.
 */
export function mergeTripEdit(
  opened: TripFormValues,
  edited: TripFormValues,
  current: TripFormValues,
): TripFormValues {
  const periodEdited =
    edited.startDate !== opened.startDate || edited.endDate !== opened.endDate;
  const country =
    edited.country !== opened.country ? edited.country : current.country;
  const timeZone =
    edited.timeZone !== opened.timeZone ? edited.timeZone : current.timeZone;
  return {
    title: edited.title !== opened.title.trim() ? edited.title : current.title,
    region:
      edited.region !== opened.region.trim() ? edited.region : current.region,
    country,
    // 고른 시간대가 섞여 다른 나라의 것이 되면 비운다. 지역 글로 다시 짐작한다.
    timeZone: isZoneOf(country, timeZone) ? timeZone : "",
    startDate: periodEdited ? edited.startDate : current.startDate,
    endDate: periodEdited ? edited.endDate : current.endDate,
  };
}

/** 두 값이 같은 여행 정보인가 */
export function sameTripValues(a: TripFormValues, b: TripFormValues): boolean {
  return (
    a.title === b.title &&
    a.region === b.region &&
    a.country === b.country &&
    a.timeZone === b.timeZone &&
    a.startDate === b.startDate &&
    a.endDate === b.endDate
  );
}
