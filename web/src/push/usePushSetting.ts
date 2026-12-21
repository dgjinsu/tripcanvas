import { useState } from "react";
import type { PushPrefs } from "../api/endpoints";
import type { KeyValueStorage } from "../auth/tokenStorage";
import type { PushApi } from "../tripMap/tripServices";
import {
  browserFacts,
  changePush,
  PUSH_DEFAULT,
  pushSupport,
  readPushPrefs,
  realPushBrowser,
  type BrowserFacts,
  type PushBrowser,
  type PushChange,
  type PushSupport,
} from "./pushDevice";

/** 고치지 못한 까닭. 화면이 알린다 */
export type PushProblem = "denied" | "server-off" | "failed";

export type PushView =
  | { kind: "unavailable"; reason: Exclude<PushSupport, "ready"> }
  | { kind: "off"; busy: boolean; problem: PushProblem | null }
  | {
      kind: "on";
      prefs: PushPrefs;
      busy: boolean;
      problem: PushProblem | null;
    };

export interface PushSetting {
  view: PushView;
  /** `알림 받기`. 누른 그 자리에서 부른다. 권한을 묻는 것이 첫 기다림이다 */
  turnOn: () => void;
  /** 종류를 켜고 끈다. 둘 다 끄면 이 기기에서 꺼진다 */
  change: (prefs: PushPrefs) => void;
}

function initialView(
  facts: BrowserFacts,
  browser: PushBrowser,
  storage: () => KeyValueStorage,
  tripId: string,
): PushView {
  const support = pushSupport(facts);
  if (support !== "ready") {
    return { kind: "unavailable", reason: support };
  }
  const permission = browser.permission();
  const prefs = (() => {
    try {
      return readPushPrefs(storage(), tripId);
    } catch {
      return null;
    }
  })();
  if (prefs !== null && permission === "granted") {
    return { kind: "on", prefs, busy: false, problem: null };
  }
  return {
    kind: "off",
    busy: false,
    problem: permission === "denied" ? "denied" : null,
  };
}

/**
 * 새 소식 패널의 `이 기기 알림`(결정 0092). 이 기기에서 이 여행의 댓글 알림을 켜고 끈다.
 * 브라우저와 지금 기기의 사정은 시험이 바꿔 끼운다.
 */
export function usePushSetting({
  tripId,
  api,
  openStorage,
  browser: givenBrowser,
  facts: givenFacts,
}: {
  tripId: string;
  api: PushApi;
  openStorage: () => KeyValueStorage;
  browser?: PushBrowser | undefined;
  facts?: BrowserFacts | undefined;
}): PushSetting {
  const [browser] = useState(() => givenBrowser ?? realPushBrowser());
  const [view, setView] = useState<PushView>(() =>
    initialView(givenFacts ?? browserFacts(), browser, openStorage, tripId),
  );

  const run = (prefs: PushPrefs) => {
    if (view.kind === "unavailable" || view.busy) {
      return;
    }
    const before = view;
    let storage: KeyValueStorage;
    try {
      storage = openStorage();
    } catch {
      setView({ ...before, problem: "failed" });
      return;
    }
    // 권한을 묻는 것이 이 누름의 첫 일이다. 상태를 바꾸는 것은 그 뒤다.
    const pending = changePush({ tripId, api, browser, storage }, prefs);
    // 켠 뒤 종류를 바꾸면 체크 칸은 바로 바꿔 보인다. 실패하면 앞 상태로 돌린다.
    setView(
      before.kind === "on"
        ? { kind: "on", prefs, busy: true, problem: null }
        : { ...before, busy: true, problem: null },
    );
    void pending.then((result: PushChange) => {
      if (result === "on") {
        setView({ kind: "on", prefs, busy: false, problem: null });
      } else if (result === "off") {
        setView({ kind: "off", busy: false, problem: null });
      } else {
        setView({ ...before, busy: false, problem: result });
      }
    });
  };

  return {
    view,
    turnOn: () => run(PUSH_DEFAULT),
    change: run,
  };
}
