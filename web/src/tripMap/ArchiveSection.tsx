import { Notice } from "../components/ui";
import type { OwnerTools } from "./tripManage";
import { useAsyncAction } from "./useAsyncAction";

/**
 * 여행 설정의 보관(시안 W43의 '여행 보관하기', 결정 0108). 만든 사람에게만 보인다.
 * 보관해도 여행은 그대로 열리고 고칠 수 있다. 목록에서 접을 뿐이라 한 번 더 묻지 않는다.
 */
export function ArchiveSection({
  archived,
  owner,
}: {
  archived: boolean;
  owner: OwnerTools;
}) {
  const action = useAsyncAction("manage");
  return (
    <section className="dialog-section" aria-label="보관">
      <div className="row spread">
        {/* 누른 뒤 글이 바뀌는 것을 낭독기도 읽는다 */}
        <span aria-live="polite">
          {archived
            ? "보관한 여행이에요. 목록에서 접혀 있고, 고치는 것은 그대로예요."
            : "보관하면 모두의 목록에서 접혀요. 여행은 그대로이고 언제든 되돌려요."}
        </span>
        <button
          type="button"
          className="btn"
          aria-label={archived ? "보관 되돌리기" : "여행 보관하기"}
          disabled={action.busy}
          onClick={() => void action.run(() => owner.setArchived(!archived))}
        >
          {archived ? "되돌리기" : "보관하기"}
        </button>
      </div>
      {action.error !== null && <Notice tone="danger">{action.error}</Notice>}
    </section>
  );
}
