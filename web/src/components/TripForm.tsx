import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { errorMessage, type ErrorContext } from "../api/errorMessages";
import { Notice } from "./ui";
import { DOMESTIC, otherCountries, POPULAR_COUNTRIES } from "../trip/countries";
import { guessZone, zoneChoices } from "../trip/timeZones";
import { dayCount, formatDateRange } from "../trip/days";
import {
  followStart,
  MAX_DAYS,
  REGION_MAX,
  TITLE_MAX,
  validateTripForm,
  type TripFormErrors,
  type TripFormValues,
} from "../trip/tripForm";

/**
 * 여행의 제목, 시작·끝 날짜, 나라, 지역을 받는 폼. 여행 만들기(F-01)와 고치기(결정 0033)가 같이 쓴다.
 * 나라는 국내와 해외를 가른다. 해외면 지도와 장소 검색이 카카오가 아니다(결정 0087, 0088).
 * `submit`이 던지면 `errorContext`로 안내 문구를 만들어 폼에 보여 준다.
 */
export function TripForm({
  heading,
  initial,
  submitLabel,
  sendingLabel,
  errorContext,
  canCancel,
  onCancel,
  submit,
  note,
  daysText = (days) => `Day ${days}개가 만들어져요.`,
  className = "card",
  autoFocus = false,
}: {
  heading: string;
  initial: TripFormValues;
  submitLabel: string;
  sendingLabel: string;
  errorContext: ErrorContext;
  canCancel: boolean;
  onCancel: () => void;
  /** 끝나면 폼을 닫는 것은 부르는 쪽이 한다 */
  submit: (values: TripFormValues) => Promise<void>;
  /** 기간 아래에 붙이는 안내. 지금 입력값을 받는다 */
  note?: (values: TripFormValues) => ReactNode;
  /** 기간 뒤에 붙는 말. 처음 만들 때의 말이 기본이다 */
  daysText?: (days: number) => string;
  className?: string;
  /** 열리면 첫 칸에 초점을 둔다 */
  autoFocus?: boolean;
}) {
  const id = useId();
  const [values, setValues] = useState(initial);
  /** 끝 날짜를 사람이 골랐는지. 고르기 전에는 시작 날짜를 따라간다 */
  const endChosen = useRef(initial.endDate !== "");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (autoFocus) {
      form.current?.querySelector("input")?.focus();
    }
  }, [autoFocus]);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const result = validateTripForm(values);
  // 처음 보낼 때까지는 오류를 숨긴다. 한 번 보낸 뒤로는 고칠 때마다 다시 본다.
  const errors: TripFormErrors = submitted && !result.ok ? result.errors : {};
  const days = dayCount(values.startDate, values.endDate);

  const set = (name: keyof TripFormValues) => (value: string) => {
    if (name === "endDate") {
      endChosen.current = value !== "";
    }
    const chosen = endChosen.current;
    setValues((v) =>
      name === "startDate"
        ? followStart(v, value, chosen)
        : name === "country"
          ? // 고른 시간대는 그 나라 것이라 나라를 바꾸면 비운다. 지역 글로 다시 짐작한다.
            { ...v, country: value, timeZone: "" }
          : { ...v, [name]: value },
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    setServerError(null);
    if (!result.ok) {
      // 고칠 첫 칸으로 간다. 화면에 놓인 순서로 찾는다.
      const { errors: found } = result;
      [
        ...event.currentTarget.querySelectorAll<
          HTMLInputElement | HTMLSelectElement
        >("input, select"),
      ]
        .find((input) => input.name in found)
        ?.focus();
      return;
    }
    setSending(true);
    try {
      await submit(result.value);
    } catch (error) {
      setServerError(errorMessage(error, errorContext));
    }
    setSending(false);
  };

  const field = (
    name: keyof TripFormValues,
    label: string,
    input: {
      type?: string;
      maxLength?: number;
      placeholder?: string;
      min?: string;
    },
  ) => {
    const error = errors[name];
    const inputId = `${id}-${name}`;
    const errorId = `${inputId}-error`;
    return (
      <div className="field">
        <label htmlFor={inputId}>{label}</label>
        <input
          id={inputId}
          className="input"
          name={name}
          type={input.type ?? "text"}
          value={values[name]}
          maxLength={input.maxLength}
          placeholder={input.placeholder}
          min={input.min}
          aria-invalid={error !== undefined}
          aria-describedby={error !== undefined ? errorId : undefined}
          onChange={(e) => set(name)(e.target.value)}
        />
        {error !== undefined && (
          <span id={errorId} className="field-error">
            {error}
          </span>
        )}
      </div>
    );
  };

  return (
    <form
      ref={form}
      className={className}
      aria-labelledby={`${id}-heading`}
      noValidate
      onSubmit={(e) => void handleSubmit(e)}
    >
      <h2 id={`${id}-heading`} className="section-title">
        {heading}
      </h2>
      {field("title", "제목", {
        maxLength: TITLE_MAX,
        placeholder: "예: 부산 2박 3일",
      })}
      <div className="field-row">
        {field("startDate", "시작 날짜", { type: "date" })}
        {field("endDate", "끝 날짜", {
          type: "date",
          min: values.startDate || undefined,
        })}
      </div>
      <CountryField
        id={`${id}-country`}
        value={values.country}
        error={errors.country}
        onChange={(value) => set("country")(value)}
      />
      {field("region", "지역", {
        maxLength: REGION_MAX,
        placeholder: values.country === DOMESTIC ? "예: 부산" : "예: Osaka",
      })}
      {values.country !== DOMESTIC && (
        <p className="faint">
          해외 지역은 영어나 현지 이름으로 적어요. 지도가 그 지역에서 시작해요.
        </p>
      )}
      <TimeZoneField
        id={`${id}-timeZone`}
        values={values}
        error={errors.timeZone}
        onChange={(value) => set("timeZone")(value)}
      />
      <p className="faint" aria-live="polite">
        {days > 0 && days <= MAX_DAYS
          ? `${formatDateRange(values.startDate, values.endDate)} · ${daysText(days)}`
          : `기간은 ${MAX_DAYS}일까지 정할 수 있어요.`}
      </p>
      {note?.(values)}
      {serverError !== null && <Notice tone="danger">{serverError}</Notice>}
      <div className="row">
        <button type="submit" className="btn primary" disabled={sending}>
          {sending ? sendingLabel : submitLabel}
        </button>
        {canCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            닫기
          </button>
        )}
      </div>
    </form>
  );
}

/** 나라 고르기. 국내, 자주 가는 나라, 나머지 나라 순서다 */
function CountryField({
  id,
  value,
  error,
  onChange,
}: {
  id: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const errorId = `${id}-error`;
  return (
    <div className="field">
      <label htmlFor={id}>나라</label>
      <select
        id={id}
        className="input"
        name="country"
        value={value}
        aria-invalid={error !== undefined}
        aria-describedby={error !== undefined ? errorId : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value={DOMESTIC}>국내 (대한민국)</option>
        <optgroup label="해외">
          {POPULAR_COUNTRIES.map((country) => (
            <option key={country.code} value={country.code}>
              {country.name}
            </option>
          ))}
        </optgroup>
        <optgroup label="다른 나라">
          {otherCountries().map((country) => (
            <option key={country.code} value={country.code}>
              {country.name}
            </option>
          ))}
        </optgroup>
      </select>
      {error !== undefined && (
        <span id={errorId} className="field-error">
          {error}
        </span>
      )}
    </div>
  );
}

/**
 * 시간대 고르기(결정 0095). 시간대가 여럿인 나라에서만 그린다.
 * 고르기 전에는 지역 글로 짐작한 줄을 보여 준다. 지역을 고치면 따라 바뀐다. 고른 뒤에는 그대로 둔다.
 */
function TimeZoneField({
  id,
  values,
  error,
  onChange,
}: {
  id: string;
  values: TripFormValues;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const choices = zoneChoices(values.country);
  if (choices === null) {
    return null;
  }
  const errorId = `${id}-error`;
  const noteId = `${id}-note`;
  return (
    <div className="field">
      <label htmlFor={id}>시간대</label>
      <select
        id={id}
        className="input"
        name="timeZone"
        value={values.timeZone || guessZone(values.country, values.region)}
        aria-invalid={error !== undefined}
        aria-describedby={error !== undefined ? errorId : noteId}
        onChange={(e) => onChange(e.target.value)}
      >
        {choices.map((choice) => (
          <option key={choice.zone} value={choice.zone}>
            {choice.label}
          </option>
        ))}
      </select>
      {error !== undefined ? (
        <span id={errorId} className="field-error">
          {error}
        </span>
      ) : (
        <span id={noteId} className="faint">
          {values.timeZone === ""
            ? "지역으로 골랐어요. 오늘 Day와 일정 시각을 이 시간대로 세요."
            : "오늘 Day와 일정 시각을 이 시간대로 세요."}
        </span>
      )}
    </div>
  );
}
