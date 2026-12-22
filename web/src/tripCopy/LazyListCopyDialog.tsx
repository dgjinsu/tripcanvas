import type { ComponentProps, ReactNode } from "react";
import { ChunkLoader } from "../components/ChunkLoader";
import { Dialog } from "../components/Dialog";
import { LazyChunk } from "../components/lazyChunk";
import { Loading, Notice } from "../components/ui";
import type { ListCopyDialog as LoadedDialog } from "./ListCopyDialog";

// 내 여행 목록의 복사 창은 누를 때 받는다(결정 0110). 실시간 연결과 Yjs를 첫 화면에 싣지 않는다.

type Props = ComponentProps<typeof LoadedDialog>;

const chunk = new LazyChunk<Props>(() =>
  import("./ListCopyDialog").then((m) => m.ListCopyDialog),
);

/** `ListCopyDialog`와 같다. 처음 열 때 코드를 받는 동안 같은 창에 불러오는 중을 띄운다 */
export function ListCopyDialog(props: Props) {
  const frame = (body: ReactNode) => (
    <Dialog
      title="복사해서 새 여행"
      sub={props.trip.title}
      onClose={props.onClose}
      className="copy-dialog"
    >
      {body}
    </Dialog>
  );
  return (
    <ChunkLoader
      chunk={chunk}
      props={props}
      loading={frame(<Loading label="복사할 여행을 불러오는 중이에요." />)}
      failed={(retry) =>
        frame(
          <Notice tone="warn">
            <span>
              복사 창을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해
              주세요.
            </span>
            <button type="button" className="btn" onClick={retry}>
              다시 시도
            </button>
          </Notice>,
        )
      }
    />
  );
}
