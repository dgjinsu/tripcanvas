import type { ConnectionState } from "../realtime/tripConnection";

const CONNECTION_TEXT: Record<
  ConnectionState["status"],
  { text: string; tone: "ok" | "warn" | "danger" | "" }
> = {
  connecting: { text: "연결하는 중이에요", tone: "" },
  connected: { text: "여행 문서를 맞추는 중이에요", tone: "" },
  synced: { text: "실시간으로 연결됐어요", tone: "ok" },
  disconnected: {
    text: "연결이 끊겼어요. 다시 연결하는 중이에요",
    tone: "warn",
  },
  unavailable: {
    text: "서버가 여행 문서를 열지 못했어요. 다시 시도하는 중이에요",
    tone: "warn",
  },
  rejected: { text: "실시간 서버가 연결을 거절했어요", tone: "danger" },
};

/** 실시간 연결 상태. "연결됐어요"는 서버와 문서를 맞췄다는 뜻이지 저장됐다는 뜻은 아니다(결정 0015) */
export function ConnectionBadge({ state }: { state: ConnectionState }) {
  const { text, tone } = CONNECTION_TEXT[state.status];
  return (
    <div className="connection" role="status" aria-label="연결 상태">
      <span className={`chip ${tone}`}>
        <span className="dot" aria-hidden="true" />
        {text}
      </span>
      {(state.status === "disconnected" || state.status === "unavailable") &&
        state.localLoaded && (
          <span className="faint">이 기기에 저장된 내용은 그대로 있어요.</span>
        )}
    </div>
  );
}
