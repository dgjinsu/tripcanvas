import { useSyncExternalStore } from "react";
import { Dialog } from "../components/Dialog";
import { SHORTCUTS, undoLabels } from "./shortcuts";
import {
  setSingleKeys,
  singleKeysOn,
  subscribeSingleKeys,
} from "./shortcutSetting";
import type { Shortcuts } from "./useShortcuts";
import "./shortcutHelp.css";

interface HelpRow {
  keys: readonly string[];
  text: string;
}

function KeyList({ title, rows }: { title: string; rows: readonly HelpRow[] }) {
  return (
    <section className="shortcut-group">
      <h3 className="field-label">{title}</h3>
      <dl className="shortcut-list">
        {rows.map((row) => (
          <div key={row.text} className="shortcut-row">
            <dt>
              {row.keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </dt>
            <dd>{row.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** 단축키 도움말과 낭독기 알림(결정 0057). 지금 권한으로 쓸 수 있는 키만 적는다 */
export function ShortcutHelp({
  shortcuts,
  canEdit,
}: {
  shortcuts: Shortcuts;
  canEdit: boolean;
}) {
  const on = useSyncExternalStore(subscribeSingleKeys, singleKeysOn);
  const undo = undoLabels(navigator.platform);
  return (
    <>
      <p className="visually-hidden" role="status">
        {shortcuts.note}
      </p>
      {shortcuts.helpOpen && (
        <Dialog title="단축키" onClose={shortcuts.closeHelp}>
          {canEdit && (
            <p className="sub">
              지도를 우클릭하거나 길게 누르면 그 자리에 장소를 넣어요.
            </p>
          )}
          <KeyList
            title="한 글자 키"
            rows={SHORTCUTS.filter((s) => canEdit || !s.edit)
              .map((s): HelpRow => ({ keys: [s.label], text: s.text }))
              // 커서 채팅이 따로 듣는 키다(shortcutKeys.ts의 isChatKey).
              .concat({ keys: ["/"], text: "커서 옆에 글 쓰기" })}
          />
          <label className="shortcut-switch">
            <input
              type="checkbox"
              checked={on}
              onChange={(event) => setSingleKeys(event.target.checked)}
            />
            한 글자 단축키 쓰기
          </label>
          <p className="faint">
            글을 쓰는 동안과 핀 페이지를 연 동안에는 듣지 않아요. 끄면 이
            기기에서만 꺼져요.
          </p>
          <KeyList
            title="늘 쓰는 키"
            rows={[
              { keys: ["Esc"], text: "카드와 패널 닫기, 따라가기 멈추기" },
              ...(canEdit
                ? [
                    { keys: [undo.undo], text: "되돌리기" },
                    { keys: [undo.redo], text: "다시 하기" },
                  ]
                : []),
              { keys: ["←", "→"], text: "탭에 초점이 있을 때 탭 옮기기" },
              ...(canEdit
                ? [
                    {
                      keys: ["↑", "↓"],
                      text: "순서 손잡이에 초점이 있을 때 순서 바꾸기",
                    },
                  ]
                : []),
            ]}
          />
          <p className="faint">
            쓰는 방법은{" "}
            <a href="/help" target="_blank" rel="noopener">
              도움말
              <span className="visually-hidden"> (새 탭에서 열려요)</span>
            </a>
            에 있어요.
          </p>
        </Dialog>
      )}
    </>
  );
}

/** 도움말을 여는 단추. 한 글자 키를 꺼도 여기로 열어 다시 켠다 */
export function ShortcutHelpButton({ shortcuts }: { shortcuts: Shortcuts }) {
  return (
    <button
      type="button"
      className="btn shortcut-help-button"
      aria-label="단축키 보기"
      aria-haspopup="dialog"
      title={shortcuts.hint("help") ?? "단축키 보기"}
      onClick={shortcuts.openHelp}
    >
      <span aria-hidden="true">?</span>
    </button>
  );
}
