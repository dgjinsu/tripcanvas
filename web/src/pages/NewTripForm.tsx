import { useId, useState, type FormEvent } from "react";
import { errorMessage } from "../api/errorMessages";
import { createTrip, type CreatedTrip } from "../api/endpoints";
import { Notice } from "../components/ui";
import { dayCount, formatDateRange } from "../trip/days";
import {
  MAX_DAYS,
  REGION_MAX,
  TITLE_MAX,
  validateTripForm,
  type TripFormErrors,
  type TripFormValues,
} from "../trip/tripForm";

const EMPTY: TripFormValues = {
  title: "",
  startDate: "",
  endDate: "",
  region: "",
};

/** 여행 만들기(F-01). 제목, 시작·끝 날짜, 지역을 받는다. */
export function NewTripForm({
  canCancel,
  onCancel,
  onCreated,
}: {
  canCancel: boolean;
  onCancel: () => void;
  onCreated: (created: CreatedTrip) => void;
}) {
  const id = useId();
  const [values, setValues] = useState(EMPTY);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const result = validateTripForm(values);
  // 처음 보낼 때까지는 오류를 숨긴다. 한 번 보낸 뒤로는 고칠 때마다 다시 본다.
  const errors: TripFormErrors = submitted && !result.ok ? result.errors : {};
  const days = dayCount(values.startDate, values.endDate);

  const set = (name: keyof TripFormValues) => (value: string) =>
    setValues((v) => ({ ...v, [name]: value }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    setServerError(null);
    if (!result.ok) {
      return;
    }
    setSending(true);
    try {
      onCreated(await createTrip(result.value));
    } catch (error) {
      setServerError(errorMessage(error, "createTrip"));
      setSending(false);
    }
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
      className="card"
      aria-labelledby={`${id}-heading`}
      noValidate
      onSubmit={(e) => void handleSubmit(e)}
    >
      <h2 id={`${id}-heading`} className="section-title">
        새 여행 만들기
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
      {field("region", "지역", {
        maxLength: REGION_MAX,
        placeholder: "예: 부산",
      })}
      <p className="faint" aria-live="polite">
        {days > 0 && days <= MAX_DAYS
          ? `${formatDateRange(values.startDate, values.endDate)} · Day ${days}개가 만들어져요.`
          : `기간은 ${MAX_DAYS}일까지 정할 수 있어요.`}
      </p>
      {serverError !== null && <Notice tone="danger">{serverError}</Notice>}
      <div className="row">
        <button type="submit" className="btn primary" disabled={sending}>
          {sending ? "만드는 중이에요" : "여행 만들기"}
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
