import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Participant } from "../api/endpoints";
import {
  cleanComment,
  COMMENT_TEXT_MAX,
  TRIP_COMMENTS_MAX,
  type AddCommentResult,
  type PinComment,
} from "../collab/comments";
import { Avatar } from "../components/ui";
import { useFocusHandoff } from "../components/useFocusHandoff";
import { formatMoment } from "../trip/days";
import { UNKNOWN_PERSON } from "../trip/participants";

/** 접었을 때 보이는 최근 댓글 수 */
const SHOWN = 3;

/** "방금"을 시각으로 바꾸려고 다시 보는 간격 */
const CLOCK_MS = 30_000;

/** 쓴 시각. 1분이 안 됐거나 다른 기기의 시계가 앞서서 앞날이면 "방금"이다 */
function CommentTime({ at, now }: { at: number | null; now: number }) {
  if (at === null) {
    return null;
  }
  return (
    <span className="faint">
      {at > now - 60_000 ? "방금" : formatMoment(at)}
    </span>
  );
}

/**
 * 핀 카드의 댓글(결정 0059). 오래된 것부터 보여 주고, 많으면 최근 것만 편다.
 * 카드가 열려 있고 탭이 보이는 동안은 읽은 것으로 적는다.
 * 글은 그대로 보여 준다. 링크로 바꾸지 않는다.
 */
export function PinComments({
  comments,
  isUnread,
  participants,
  canEdit,
  canDelete,
  draft: savedDraft,
  onDraft,
  onAdd,
  onDelete,
  onSeen,
}: {
  /** 먼저 쓴 것부터 */
  comments: readonly PinComment[];
  /** 남이 썼고 이 기기에서 읽지 않은 댓글인지 */
  isUnread: (comment: PinComment) => boolean;
  participants: readonly Participant[];
  canEdit: boolean;
  canDelete: (comment: PinComment) => boolean;
  /** 쓰다 만 글 */
  draft: string;
  onDraft: (text: string) => void;
  onAdd: (text: string) => AddCommentResult;
  onDelete: (comment: PinComment) => void;
  /** 읽은 댓글 id. 렌더마다 같은 함수여야 한다 */
  onSeen: (ids: readonly string[]) => void;
}) {
  const id = useId();
  const [box, handoff] = useFocusHandoff<HTMLDivElement>();
  const [draft, setDraft] = useState(savedDraft);
  const [problem, setProblem] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // 접힌 자리에 안 읽은 댓글이 있으면 편다. 끊긴 채 쓴 댓글은 가운데로 들어오고, 탭을 벗어난 사이 여럿이 올 수 있다.
  // 읽은 것으로 적기 전에 펴야 해서 이펙트가 아니라 그리는 중에 정한다.
  if (!expanded && comments.slice(0, -SHOWN).some(isUnread)) {
    setExpanded(true);
  }

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const mark = () => {
      if (document.visibilityState === "visible") {
        onSeen(comments.map((comment) => comment.id));
      }
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [comments, onSeen]);

  // 댓글이 늘거나 쓰는 글이 길어지면 입력칸이 카드 아래로 밀린다. 쓰는 중이면 보이는 자리로 따라간다.
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    if (form.current?.contains(document.activeElement)) {
      form.current.scrollIntoView({ block: "nearest" });
    }
  }, [comments, draft]);

  const change = (text: string) => {
    setDraft(text);
    onDraft(text);
    setProblem(null);
  };
  const send = (text: string) => {
    if (cleanComment(text) === "") {
      return;
    }
    const result = onAdd(text);
    if (result === "full") {
      setProblem(
        `이 여행의 댓글이 ${TRIP_COMMENTS_MAX.toLocaleString("ko-KR")}개를 채웠어요. 지난 댓글을 지우면 다시 쓸 수 있어요.`,
      );
      return;
    }
    if (result === "added") {
      change("");
    }
  };

  const hidden = expanded ? 0 : Math.max(0, comments.length - SHOWN);
  return (
    <div
      ref={box}
      className="pin-section"
      role="group"
      aria-labelledby={`${id}-title`}
    >
      <span
        id={`${id}-title`}
        className="field-label"
        tabIndex={-1}
        data-focus-next
      >
        댓글 {comments.length}
      </span>
      {hidden > 0 && (
        <button
          type="button"
          className="btn small comments-more"
          onClick={() => {
            handoff();
            setExpanded(true);
          }}
        >
          이전 댓글 {hidden}개 보기
        </button>
      )}
      {comments.length > 0 ? (
        <ul className="comments" aria-labelledby={`${id}-title`}>
          {comments.slice(hidden).map((comment) => {
            const person =
              participants.find((p) => p.id === comment.by) ?? null;
            const name = person?.nickname ?? "알 수 없는 사람";
            return (
              <li key={comment.id} className="comment">
                <Avatar {...(person ?? UNKNOWN_PERSON)} />
                <div className="comment-body">
                  <span className="comment-head">
                    <strong>{name}</strong>
                    <CommentTime at={comment.at} now={now} />
                    {canDelete(comment) && (
                      <button
                        type="button"
                        className="link-button comment-delete"
                        aria-label={`${name}의 댓글 지우기: ${comment.text}`}
                        onClick={() => {
                          handoff();
                          onDelete(comment);
                        }}
                      >
                        지우기
                      </button>
                    )}
                  </span>
                  <span className="comment-text">{comment.text}</span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        !canEdit && <span className="faint">아직 댓글이 없어요.</span>
      )}
      {canEdit && (
        <form
          ref={form}
          className="comment-form"
          onSubmit={(event) => {
            event.preventDefault();
            send(draft);
            // 보내면 단추가 꺼져 초점을 잃는다. 이어 친 글자가 단축키로 눌리지 않게 한다.
            event.currentTarget.querySelector("textarea")?.focus();
          }}
        >
          {/* 같은 글을 뒤에 그려 높이를 잰다(tripMap.css의 .comment-input) */}
          <div className="comment-input" data-text={draft}>
            <textarea
              className="input"
              aria-label="댓글 쓰기"
              aria-describedby={problem ? `${id}-problem` : undefined}
              placeholder="예: 여긴 주차가 안 돼"
              rows={1}
              value={draft}
              maxLength={COMMENT_TEXT_MAX}
              enterKeyHint="send"
              onChange={(event) => {
                // 한글을 조합하는 중에 누른 Enter는 keydown이 아니라 줄바꿈 입력으로 온다.
                const { inputType } = event.nativeEvent as InputEvent;
                if (inputType === "insertLineBreak") {
                  const text = event.target.value.replace(/[\r\n]+/g, "");
                  change(text);
                  send(text);
                } else {
                  change(event.target.value.replace(/\s*[\r\n]+\s*/g, " "));
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send(draft);
                }
              }}
            />
          </div>
          <button type="submit" className="btn" disabled={draft.trim() === ""}>
            남기기
          </button>
        </form>
      )}
      {problem && (
        <span id={`${id}-problem`} className="comment-problem" role="alert">
          {problem}
        </span>
      )}
    </div>
  );
}
