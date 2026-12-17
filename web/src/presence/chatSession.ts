// 내 커서 채팅(결정 0056). 열기, 치기, 닫기와 글이 사라지는 때를 정한다. React를 쓰지 않는다.
// 글은 접속 상태로만 보낸다. 문서, API 서버, 브라우저 저장소에 남기지 않는다.
import { cleanChat } from "./chatText";

/** 이만큼 치지 않으면 글이 사라진다(ms) */
export const CHAT_IDLE_MS = 5000;
/**
 * 빈 입력칸은 이만큼 더 둔다(ms). 글과 함께 닫으면 이어서 친 글자가 글자 하나짜리 단축키로 들어간다.
 */
export const CHAT_EMPTY_MS = 10_000;

export interface ChatState {
  /** 입력칸이 열려 있다 */
  open: boolean;
  /** 친 글 그대로다. 닫은 뒤에도 사라질 때까지 남는다 */
  text: string;
}

export interface ChatSession {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ChatState;
  /** 입력칸을 연다. 앞의 글이 남아 있으면 지우고 새로 시작한다 */
  open: () => void;
  /** 입력칸의 글이 바뀌었다. 닫힌 뒤에 늦게 온 것은 버린다 */
  type: (text: string) => void;
  /** 입력칸을 닫는다. 글은 사라질 때까지 남긴다 */
  finish: () => void;
  /** 글을 지우고 닫는다 */
  cancel: () => void;
}

const CLOSED: ChatState = { open: false, text: "" };

export function createChatSession(options: {
  /** 남에게 보낸다. null이면 글이 없다 */
  say: (text: string | null) => void;
}): ChatSession {
  const { say } = options;
  const listeners = new Set<() => void>();
  let state = CLOSED;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const setState = (next: ChatState) => {
    if (next.open !== state.open || next.text !== state.text) {
      state = next;
      for (const listener of [...listeners]) {
        listener();
      }
    }
  };

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const after = (ms: number, run: () => void) => {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      run();
    }, ms);
  };

  const cancel = () => {
    clearTimer();
    setState(CLOSED);
    say(null);
  };
  const empty = () => {
    setState({ open: true, text: "" });
    say(null);
    after(CHAT_EMPTY_MS, cancel);
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => state,
    open() {
      if (!state.open) {
        empty();
      }
    },
    type(text) {
      if (!state.open) {
        return;
      }
      setState({ open: true, text });
      const clean = cleanChat(text);
      say(clean);
      if (clean === null) {
        after(CHAT_EMPTY_MS, cancel);
        return;
      }
      // 한글은 마지막 글자가 늘 조합 중이다. 조합 중이어도 시간을 센다.
      after(CHAT_IDLE_MS, () => (state.open ? empty() : cancel()));
    },
    finish() {
      if (!state.open) {
        return;
      }
      if (cleanChat(state.text) === null) {
        cancel();
      } else {
        setState({ open: false, text: state.text });
      }
    },
    cancel() {
      if (state.open || state.text !== "") {
        cancel();
      }
    },
  };
}
