import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { hearsSingleKey } from "./shortcutKeys";
import {
  SHORTCUTS,
  shortcutOf,
  undoLabels,
  type ShortcutId,
  type ShortcutPress,
} from "./shortcuts";
import { singleKeysOn, subscribeSingleKeys } from "./shortcutSetting";
import { ALL_TAB, CANDIDATES_TAB, nextTabIndex } from "./tabKeys";
import { isTextTarget } from "./undoKeys";

/** 쓰던 칸이 사라진 뒤에도 이어 치는 글자로 볼 시간 */
const TYPING_MS = 1000;

/** 단축키가 부르는 일. 모두 화면의 단추가 하는 일과 같다 */
interface ShortcutTargets {
  mobile: boolean;
  canEdit: boolean;
  board: boolean;
  /** 핀 페이지가 열려 있다. 편집기 메뉴가 패널 밖에 떠도 글 쓰는 중으로 본다 */
  pageOpen: boolean;
  /** 여행 카드의 탭. 화면에 보이는 차례다(tabKeys.ts의 tripTabNumbers) */
  tabs: readonly number[];
  tab: number;
  onTab: (tab: number) => void;
  onView: (view: "map" | "board") => void;
  onPaste: () => void;
  onLodging: () => void;
  /** 카드를 연 핀에 투표하거나 취소하고, 낭독기가 읽을 글을 돌려준다. 투표할 핀이 없으면 null이다 */
  onVote: (() => string) | null;
}

export interface Shortcuts {
  helpOpen: boolean;
  openHelp: () => void;
  closeHelp: () => void;
  /** 단축키로 한 일. 낭독기가 읽는다 */
  note: string;
  /** 단추에 붙일 툴팁. 지금 듣지 않는 키면 undefined다 */
  hint: (id: ShortcutId | "undo" | "redo") => string | undefined;
}

/** 마우스나 손가락으로 끄는 중인지 본다. 끄는 사이 화면을 바꾸면 놓을 자리가 사라진다 */
function usePointerPressed() {
  const pressed = useRef(false);
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      pressed.current =
        event.type !== "pointerup" &&
        event.type !== "pointercancel" &&
        event.buttons !== 0;
    };
    const types = [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
    ] as const;
    for (const type of types) {
      window.addEventListener(type, onPointer, true);
    }
    return () => {
      for (const type of types) {
        window.removeEventListener(type, onPointer, true);
      }
    };
  }, []);
  return pressed;
}

/**
 * 쓰던 칸이 방금 사라졌는지 본다. 남이 핀을 지우면 카드가 닫히며 칸도 사라진다.
 * 그 뒤 이어 친 글자는 단축키가 아니다. 이어 치는 동안에는 시간을 다시 센다.
 */
function useLostTyping() {
  const last = useRef<{ field: Element; at: number } | null>(null);
  return (event: KeyboardEvent): boolean => {
    if (isTextTarget(event.target)) {
      last.current = { field: event.target as Element, at: event.timeStamp };
      return false;
    }
    const typing = last.current;
    if (
      typing === null ||
      typing.field.isConnected ||
      event.timeStamp - typing.at > TYPING_MS
    ) {
      last.current = null;
      return false;
    }
    typing.at = event.timeStamp;
    return true;
  };
}

/** 데스크톱 여행 화면의 한 글자 단축키(결정 0057) */
export function useShortcuts(targets: ShortcutTargets): Shortcuts {
  const { mobile } = targets;
  const [helpOpen, setHelpOpen] = useState(false);
  const [note, setNote] = useState("");
  const singleKeys = useSyncExternalStore(subscribeSingleKeys, singleKeysOn);
  const pressed = usePointerPressed();
  const lostTyping = useLostTyping();
  const helpOpener = useRef<Element | null>(null);
  const listening = !mobile && singleKeys;

  const openHelp = () => {
    helpOpener.current = document.activeElement;
    setHelpOpen(true);
  };
  const closeHelp = () => {
    flushSync(() => setHelpOpen(false));
    // 도움말을 보는 사이 남이 핀을 지우면 초점이 돌아갈 카드가 없다.
    if (helpOpener.current?.isConnected === false) {
      document.querySelector<HTMLElement>(".shortcut-help-button")?.focus();
    }
  };

  const showTab = (tab: number | undefined) => {
    if (tab === undefined || !targets.tabs.includes(tab)) {
      return;
    }
    const onTabList =
      document.activeElement?.matches('.trip-card [role="tab"]') ?? false;
    flushSync(() => targets.onTab(tab));
    if (onTabList) {
      document
        .querySelector<HTMLElement>(
          '.trip-card [role="tab"][aria-selected="true"]',
        )
        ?.focus();
    }
    setNote(
      tab === CANDIDATES_TAB
        ? "후보 목록을 보여 줘요."
        : tab === ALL_TAB
          ? "전체 일정을 보여 줘요."
          : `Day ${tab} 동선을 보여 줘요.`,
    );
  };

  const run = ({ id, char }: ShortcutPress) => {
    const { tabs, tab } = targets;
    switch (id) {
      case "search":
        // 보드 보기에는 검색칸이 없다. 지도 보기를 그린 다음 초점을 옮긴다.
        flushSync(() => targets.onView("map"));
        document
          .querySelector<HTMLInputElement>('.trip-card input[type="search"]')
          ?.focus();
        return;
      case "paste":
        targets.onPaste();
        return;
      case "lodging":
        targets.onLodging();
        return;
      case "board":
        targets.onView(targets.board ? "map" : "board");
        setNote(targets.board ? "지도 보기예요." : "보드 보기예요.");
        return;
      case "all":
        showTab(ALL_TAB);
        return;
      case "day":
        showTab(Number(char));
        return;
      case "candidates":
        showTab(CANDIDATES_TAB);
        return;
      case "previousTab":
      case "nextTab": {
        const key = id === "nextTab" ? "ArrowRight" : "ArrowLeft";
        const next = nextTabIndex(key, tabs.indexOf(tab), tabs.length);
        showTab(next === null ? undefined : tabs[next]);
        return;
      }
      case "vote":
        if (targets.onVote) {
          setNote(targets.onVote());
        }
        return;
      case "help":
        openHelp();
        return;
    }
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (
      lostTyping(event) ||
      targets.pageOpen ||
      pressed.current ||
      !hearsSingleKey(event)
    ) {
      return;
    }
    const press = shortcutOf(event, targets);
    if (press) {
      // 초점을 옮긴 검색칸에 누른 글자가 들어가지 않게 한다.
      event.preventDefault();
      run(press);
    }
  });
  useEffect(() => {
    if (!listening) {
      return;
    }
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [listening]);

  return {
    helpOpen: helpOpen && !mobile,
    openHelp,
    closeHelp,
    note,
    hint: (id) => {
      if (mobile) {
        return undefined;
      }
      if (id === "undo" || id === "redo") {
        return `단축키 ${undoLabels(navigator.platform)[id]}`;
      }
      const label = SHORTCUTS.find((s) => s.id === id)?.label;
      return singleKeys && label !== undefined ? `단축키 ${label}` : undefined;
    },
  };
}
