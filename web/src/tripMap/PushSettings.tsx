import { useId } from "react";
import type { KeyValueStorage } from "../auth/tokenStorage";
import type { BrowserFacts, PushBrowser } from "../push/pushDevice";
import { usePushSetting, type PushProblem } from "../push/usePushSetting";
import type { PushApi } from "./tripServices";

const UNAVAILABLE = {
  dev: "개발 서버에서는 알림을 켤 수 없어요. 빌드한 화면에서 켜 주세요.",
  unsupported: "이 브라우저는 알림을 받지 못해요.",
  "ios-browser":
    "아이폰과 아이패드는 홈 화면에 추가한 앱에서만 알림을 받아요. 사파리의 공유 단추에서 ‘홈 화면에 추가’를 누르고, 그 앱으로 이 여행을 열어 켜 주세요. iOS 16.4 이상이어야 해요.",
  "ios-old": "iOS 16.4 이상에서 알림을 받을 수 있어요.",
} as const;

const PROBLEM: Record<PushProblem, string> = {
  denied:
    "브라우저가 이 사이트의 알림을 막고 있어요. 브라우저 설정에서 허용한 뒤 다시 눌러 주세요.",
  "server-off": "지금은 서버가 알림을 보낼 수 없어요.",
  failed: "알림 설정을 바꾸지 못했어요. 다시 해 주세요.",
};

/**
 * 새 소식 패널 아래의 `이 기기 알림`(결정 0092). 여행마다, 기기마다 댓글 알림을 켜고 끈다.
 * 권한은 `알림 받기`를 누를 때만 묻는다.
 */
export function PushSettings({
  tripId,
  api,
  openStorage,
  browser,
  facts,
}: {
  tripId: string;
  api: PushApi;
  openStorage: () => KeyValueStorage;
  /** 시험이 바꿔 끼운다. 없으면 지금 브라우저다 */
  browser?: PushBrowser;
  facts?: BrowserFacts;
}) {
  const id = useId();
  const { view, turnOn, change } = usePushSetting({
    tripId,
    api,
    openStorage,
    browser,
    facts,
  });

  return (
    <section className="push-settings" aria-labelledby={id}>
      <h3 id={id}>이 기기 알림</h3>
      {view.kind === "unavailable" && (
        <p className="faint">{UNAVAILABLE[view.reason]}</p>
      )}
      {view.kind === "off" && (
        <>
          <p className="faint">
            나를 부른 댓글과, 내가 넣거나 댓글을 쓴 장소의 새 댓글을 이 기기로
            알려 줘요. 여행을 닫아 두어도 와요.
          </p>
          <button
            type="button"
            className="btn"
            onClick={turnOn}
            disabled={view.busy}
          >
            {view.busy ? "켜는 중…" : "알림 받기"}
          </button>
        </>
      )}
      {view.kind === "on" && (
        <>
          <label className="push-switch">
            <input
              type="checkbox"
              checked={view.prefs.mentions}
              disabled={view.busy}
              onChange={(event) =>
                change({ ...view.prefs, mentions: event.target.checked })
              }
            />
            나를 불렀을 때
          </label>
          <label className="push-switch">
            <input
              type="checkbox"
              checked={view.prefs.comments}
              disabled={view.busy}
              onChange={(event) =>
                change({ ...view.prefs, comments: event.target.checked })
              }
            />
            내가 넣거나 댓글을 쓴 장소에 새 댓글이 올 때
          </label>
          <p className="faint">
            둘 다 끄면 이 기기에서 꺼져요. 이 여행을 보고 있을 때는 띄우지
            않아요.
          </p>
        </>
      )}
      {view.kind !== "unavailable" && view.problem !== null && (
        <p className="push-problem" role="alert">
          {PROBLEM[view.problem]}
        </p>
      )}
    </section>
  );
}
