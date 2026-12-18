import type { ConnectionState } from "../realtime/tripConnection";

// 여행 화면의 연결 상태 표시(W50, 결정 0015, 0037).
// 이어져 있거나 잇는 중이면 여행 카드에 작은 딱지만 둔다.
// 끊기거나 서버가 문서를 열지 못하면 지도 위 가운데에 알림 띠를 띄운다.

export type ConnectionNotice =
  | { kind: "badge"; text: string; tone: "ok" | "" }
  | {
      kind: "banner";
      tone: "warn" | "danger";
      title: string;
      /** 고친 내용이 어디에 남는지. 권한과 기기 저장에 따라 다르다. */
      detail: string;
      /** `지금 연결` 버튼을 보일지. 토큰이 거절되면 다시 연결해도 같다. */
      canReconnect: boolean;
    };

/** 쓰던 내용이 어디에 남는지. 편집 권한일 때만 기기에 저장한다(결정 0015). */
export function savedWhileOffline(state: ConnectionState, canEdit: boolean) {
  if (!canEdit) {
    return "보기 전용이라 이 기기에 저장하지 않아요. 다시 연결되면 최신 내용을 보여 줘요.";
  }
  if (state.localLoaded) {
    return "쓰던 내용은 이 기기에 남아 있어요. 다시 연결되면 합쳐져요.";
  }
  // IndexedDB를 못 쓰는 브라우저다. 고친 내용은 열린 창의 문서에만 있다.
  return "이 기기에 저장하지 못하고 있어요. 다시 연결될 때까지 창을 닫지 말아 주세요.";
}

/** 인터넷이 없어 저장본으로 연 여행의 띠 제목(시안 M11, W50, 결정 0077) */
export const OFFLINE_TITLE = "인터넷이 없어 이 기기에 저장된 내용을 보여 줘요";

/** 저장본으로 열었을 때 고친 것이 어디에 남는지 */
function savedOpenDetail(state: ConnectionState, canEdit: boolean) {
  if (!canEdit) {
    return "보기 전용 여행은 장소를 이 기기에 저장하지 않아요. 인터넷이 돌아오면 보여 줘요.";
  }
  if (state.localLoaded) {
    return "고친 것은 이 기기에 남고, 인터넷이 돌아오면 합쳐져요.";
  }
  return savedWhileOffline(state, canEdit);
}

/**
 * `offline`이면 여행 정보를 서버에서 받지 못해 이 기기의 저장본으로 열었다.
 * 그때는 처음 연결하는 중에도 띠를 띄운다. 실시간 서버와 맞추면 여느 때처럼 딱지로 돌아간다.
 */
export function connectionNotice(
  state: ConnectionState,
  canEdit: boolean,
  offline = false,
): ConnectionNotice {
  if (offline && state.status !== "synced" && state.status !== "rejected") {
    return {
      kind: "banner",
      tone: "warn",
      title: OFFLINE_TITLE,
      detail: savedOpenDetail(state, canEdit),
      canReconnect: true,
    };
  }
  switch (state.status) {
    case "connecting":
      return { kind: "badge", text: "연결하는 중이에요", tone: "" };
    case "connected":
      return { kind: "badge", text: "여행 문서를 맞추는 중이에요", tone: "" };
    case "synced":
      // "연결됐어요"는 서버와 문서를 맞췄다는 뜻이지 저장됐다는 뜻은 아니다.
      return { kind: "badge", text: "실시간으로 연결됐어요", tone: "ok" };
    case "disconnected":
      return {
        kind: "banner",
        tone: "warn",
        title: "연결이 끊겼어요 · 다시 연결하는 중이에요",
        detail: savedWhileOffline(state, canEdit),
        canReconnect: true,
      };
    case "unavailable":
      return {
        kind: "banner",
        tone: "warn",
        title: "서버가 여행 문서를 열지 못했어요 · 다시 시도하는 중이에요",
        detail: savedWhileOffline(state, canEdit),
        canReconnect: true,
      };
    case "rejected":
      return {
        kind: "banner",
        tone: "danger",
        title: "실시간 서버가 연결을 거절했어요",
        detail: "입장 정보를 다시 확인하는 중이에요.",
        canReconnect: false,
      };
  }
}
