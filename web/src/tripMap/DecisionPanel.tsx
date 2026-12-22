import { useId, type ReactNode } from "react";
import { CloseButton } from "../components/ui";
import { openCount, type Decision } from "./decisions";
import "./slots.css";

/**
 * 정할 것 목록(결정 0062). 투표로 정할 자리와 숙소를 정하지 않은 밤을 Day 순서로 모은다.
 * 자리를 누르면 그 줄 아래에 후보가 펼쳐진다. 숙소는 숙소 비교로 간다.
 * 정한 자리도 제자리에 흐리게 남긴다. 누른 줄이 사라지거나 옮겨 가지 않는다.
 */
export function DecisionPanel({
  decisions,
  canEdit,
  ready,
  openId,
  nightText,
  onToggle,
  onLodging,
  onClose,
  renderSlot,
}: {
  decisions: readonly Decision[];
  canEdit: boolean;
  /** 여행 문서를 받았는지. 받기 전에는 정할 것이 없다고 하지 않는다 */
  ready: boolean;
  /** 펼친 자리 */
  openId: string | null;
  /** "1박째 · 12월 20일 밤" */
  nightText: (night: number) => string;
  onToggle: (slotId: string) => void;
  onLodging: () => void;
  onClose: () => void;
  renderSlot: (slotId: string) => ReactNode;
}) {
  const id = useId();
  const left = openCount(decisions);
  return (
    <section className="card decision-panel" aria-labelledby={`${id}-title`}>
      <div className="row spread head-row panel-head">
        <div>
          <h2 id={`${id}-title`} className="paste-title">
            정할 것
          </h2>
          {ready && (
            <span className="faint" role="status">
              {left > 0
                ? `${left}개가 남았어요.`
                : decisions.length > 0
                  ? "모두 정했어요."
                  : "지금은 정할 것이 없어요."}
            </span>
          )}
        </div>
        <CloseButton onClick={onClose} />
      </div>
      {!ready && <p className="faint">일정을 불러오는 중이에요.</p>}
      {decisions.length > 0 && (
        <ul className="decision-list" aria-label="정할 것">
          {decisions.map((decision) =>
            decision.kind === "slot" ? (
              <li key={decision.id}>
                <button
                  type="button"
                  className={
                    decision.done ? "decision-row done" : "decision-row"
                  }
                  aria-expanded={openId === decision.id}
                  onClick={() => onToggle(decision.id)}
                >
                  <span className="decision-text">
                    <span className="faint">{decision.where}</span>
                    <strong>{decision.title}</strong>
                    <span className="faint">{decision.note}</span>
                  </span>
                  <span
                    className={
                      decision.done ? "decision-state done" : "decision-state"
                    }
                  >
                    {decision.done
                      ? "정함"
                      : decision.ended
                        ? "투표 마감"
                        : "정할 자리"}
                  </span>
                  <Chevron />
                </button>
                {openId === decision.id && renderSlot(decision.id)}
              </li>
            ) : (
              <li key={`night-${decision.night}`}>
                <button
                  type="button"
                  className="decision-row"
                  onClick={onLodging}
                >
                  <span className="decision-text">
                    <span className="faint">{nightText(decision.night)}</span>
                    <strong>숙소</strong>
                    <span className="faint">{decision.note}</span>
                  </span>
                  <span className="decision-state">정할 숙소</span>
                  <Chevron />
                </button>
              </li>
            ),
          )}
        </ul>
      )}
      {canEdit && ready && (
        <p className="faint">
          아직 못 정한 밥집이 있으면 Day 탭의 &lsquo;+ 투표로 정할 자리&rsquo;로
          넣어요. 여기에 모여요.
        </p>
      )}
    </section>
  );
}

/** 누르면 펼쳐지거나 다른 패널로 간다는 표시 */
function Chevron() {
  return (
    <svg
      className="decision-chevron"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}
