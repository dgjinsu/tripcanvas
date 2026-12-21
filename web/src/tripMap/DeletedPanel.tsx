import { useEffect, useId, useState } from "react";
import type { DeletedPin, RestoreResult } from "../collab/deletedPins";
import { Avatar, CloseButton } from "../components/ui";
import { CategoryIcon } from "../map/CategoryIcon";
import { withSubject } from "../text/korean";
import { UNKNOWN_PERSON } from "../trip/participants";
import {
  agoText,
  deletedFacts,
  deletedLabel,
  restoreMessage,
} from "./deletedViews";
import "./deleted.css";

/** "5분 전"을 다시 세는 간격 */
const CLOCK_MS = 30_000;

interface PersonLike {
  id: string;
  nickname: string;
  color: string;
}

/**
 * 지운 장소(결정 0078). 누가 지웠든 30일 동안 200곳까지 모아 보여 주고 되살린다.
 * 보기 권한이면 목록만 보여 준다. 서버와 맞춘 동안에만 되살린다.
 */
export function DeletedPanel({
  pins,
  ready,
  participants,
  canEdit,
  synced,
  onRestore,
  onShow,
  onClose,
}: {
  pins: readonly DeletedPin[];
  /** 여행 문서를 받았는지. 받기 전에는 지운 장소가 없다고 하지 않는다 */
  ready: boolean;
  participants: readonly PersonLike[];
  canEdit: boolean;
  /**
   * 서버와 문서를 맞췄는지. 맞추기 전에는 남이 이미 되살린 핀을 모른 채 핀 맵을 하나 더 넣는다.
   * 합치면 한쪽 맵만 남아 남이 그사이 고친 이름과 메모가 사라질 수 있다.
   */
  synced: boolean;
  onRestore: (pinId: string) => RestoreResult;
  /** 되살린 장소의 카드를 연다 */
  onShow: (pinId: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);
  const [done, setDone] = useState<{
    pinId: string;
    text: string;
    note: string | null;
    restored: boolean;
  } | null>(null);

  const restore = (pin: DeletedPin) => {
    const message = restoreMessage(deletedLabel(pin), onRestore(pin.id));
    setDone({ pinId: pin.id, ...message });
  };

  return (
    <section className="card deleted-panel" aria-labelledby={`${id}-title`}>
      <div className="row spread head-row panel-head">
        <div>
          <h2 id={`${id}-title`} className="paste-title">
            지운 장소
          </h2>
          <span className="faint">
            누가 지웠든 30일 동안 200곳까지 모아 둬요.
          </span>
        </div>
        <CloseButton onClick={onClose} />
      </div>
      {!canEdit && <p className="faint">보기 전용이라 되살릴 수 없어요.</p>}
      {canEdit && !synced && (
        <p className="faint">연결되면 되살릴 수 있어요.</p>
      )}
      <div role="status" className="deleted-status">
        {done && (
          <div className="deleted-done">
            <p>{done.text}</p>
            {done.note !== null && <p className="faint">{done.note}</p>}
            {done.restored && (
              <button
                type="button"
                className="btn"
                onClick={() => onShow(done.pinId)}
              >
                카드 보기
              </button>
            )}
          </div>
        )}
      </div>
      {!ready && pins.length === 0 && (
        <p className="faint">지운 장소를 불러오는 중이에요.</p>
      )}
      {ready && pins.length === 0 && <p className="sub">지운 장소가 없어요.</p>}
      {pins.length > 0 && (
        <ul className="deleted-list">
          {pins.map((pin) => {
            const label = deletedLabel(pin);
            const person = participants.find((p) => p.id === pin.by);
            const name = person?.nickname ?? "알 수 없는 사람";
            const facts = deletedFacts(pin);
            return (
              <li key={pin.id} className="deleted-row">
                <span className="deleted-icon" aria-hidden="true">
                  <CategoryIcon category={pin.category} />
                </span>
                <span className="deleted-body">
                  <span className="deleted-name">{label}</span>
                  <span className="deleted-by">
                    <Avatar {...(person ?? UNKNOWN_PERSON)} />
                    <span>
                      {withSubject(name)} 지웠어요 · {agoText(pin.at, now)}
                    </span>
                  </span>
                  {facts.length > 0 && (
                    <span className="faint">{facts.join(" · ")}</span>
                  )}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    className="btn"
                    aria-label={`${label} 되살리기`}
                    disabled={!synced}
                    onClick={() => restore(pin)}
                  >
                    되살리기
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="faint">
        되살리면 표, 댓글, 동선 자리, 핀 페이지도 함께 돌아와요.
      </p>
    </section>
  );
}
