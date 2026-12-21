import type { CommentCount } from "./commentsSeen";

/** 목록 줄의 댓글 수. 안 읽은 댓글이 있으면 점을 찍는다. 댓글이 없으면 부르는 쪽이 그리지 않는다(결정 0059) */
export function CommentCountText({ comments }: { comments: CommentCount }) {
  return (
    <span className="comment-count">
      댓글 {comments.count}
      {comments.unread && (
        <>
          <span className="comment-dot" aria-hidden="true" />{" "}
          <span className="visually-hidden">새 댓글 있음</span>
        </>
      )}
    </span>
  );
}
