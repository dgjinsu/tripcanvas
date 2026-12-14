import { dayCount, parseDate } from "./days";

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
    },
  };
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
