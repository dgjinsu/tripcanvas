import type { ComponentProps, ReactNode } from "react";
import { ChunkLoader } from "../components/ChunkLoader";
import { LazyChunk } from "../components/lazyChunk";
import { Loading, Notice, TopBar } from "../components/ui";
import type { DemoImportStep as LoadedStep } from "./DemoImportStep";

// 견본 가져오기 화면(결정 0102)은 처음 보일 때 받는다(결정 0110). Yjs와 여행 복사를 첫 화면에 싣지 않는다.

type Props = ComponentProps<typeof LoadedStep>;

const chunk = new LazyChunk<Props>(() =>
  import("./DemoImportStep").then((m) => m.DemoImportStep),
);

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="page">
      <TopBar />
      <main className="content">{children}</main>
    </div>
  );
}

/** `DemoImportStep`과 같다. 처음 그릴 때 코드를 받는 동안 불러오는 중을 띄운다 */
export function DemoImportStep(props: Props) {
  return (
    <ChunkLoader
      chunk={chunk}
      props={props}
      loading={
        <Shell>
          <Loading label="견본 여행을 불러오는 중이에요." />
        </Shell>
      }
      failed={(retry) => (
        <Shell>
          <Notice tone="warn">
            <span>
              화면을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해
              주세요.
            </span>
            <button type="button" className="btn" onClick={retry}>
              다시 시도
            </button>
          </Notice>
        </Shell>
      )}
    />
  );
}
