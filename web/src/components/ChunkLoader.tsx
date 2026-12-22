import {
  Component,
  Suspense,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { ChunkLoadError, type LazyChunk } from "./lazyChunk";

/**
 * 코드 조각을 받아 그린다(결정 0110). 받는 동안은 `loading`, 받지 못하면 `failed`를 그린다.
 * 이미 받은 조각이면 기다리지 않고 바로 그린다.
 * 새로 배포한 뒤 옛 화면에서 처음 열 때도 받지 못한다. 그리다 난 다른 오류는 잡지 않고 올려 보낸다.
 */
export function ChunkLoader<P extends object>({
  chunk,
  props,
  loading,
  failed,
}: {
  chunk: LazyChunk<P>;
  props: P;
  loading: ReactNode;
  failed: (retry: () => void) => ReactNode;
}) {
  const [attempt, setAttempt] = useState(0);
  // 그리는 동안 컴포넌트가 바뀌면 안의 상태가 사라진다. 처음 고른 것을 다시 시도할 때까지 쓴다.
  const [Loaded, setLoaded] = useState<ComponentType<P>>(
    () => chunk.loaded ?? chunk.Component,
  );
  return (
    <ChunkBoundary
      key={attempt}
      failed={failed}
      onRetry={() => {
        chunk.retry();
        setLoaded(() => chunk.Component);
        setAttempt((n) => n + 1);
      }}
    >
      <Suspense fallback={loading}>
        <Loaded {...props} />
      </Suspense>
    </ChunkBoundary>
  );
}

class ChunkBoundary extends Component<
  {
    failed: (retry: () => void) => ReactNode;
    onRetry: () => void;
    children: ReactNode;
  },
  { error: Error | null }
> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return {
      error:
        error instanceof Error
          ? error
          : new Error("화면을 그리지 못했다", { cause: error }),
    };
  }

  override render() {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }
    if (!(error instanceof ChunkLoadError)) {
      throw error;
    }
    return this.props.failed(this.props.onRetry);
  }
}
