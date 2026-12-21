import {
  Component,
  lazy,
  Suspense,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import type { PinPage } from "../pinPage/PinPage";

type Load = () => Promise<{ default: typeof PinPage }>;

const loadPinPage: Load = () =>
  import("../pinPage/PinPage").then((module) => ({ default: module.PinPage }));

// 핀 페이지(BlockNote)는 처음 열 때 불러온다. 여행 화면을 여는 데 편집기 코드를 기다리지 않는다.
const LoadedPinPage = lazy(loadPinPage);

/**
 * 핀 페이지를 불러와 띄운다. 코드를 받지 못했거나 페이지가 그리다 멈추면 이 패널만 안내로 바꾼다.
 * 잡지 않으면 여행 화면 전체가 사라진다. 새로 배포한 뒤 옛 화면에서 열 때도 코드를 받지 못한다.
 */
export function PinPageLoader({
  load,
  ...props
}: ComponentProps<typeof PinPage> & {
  /** 테스트가 바꿔 끼운다 */
  load?: Load;
}) {
  const [Page, setPage] = useState(() => (load ? lazy(load) : LoadedPinPage));
  const [attempt, setAttempt] = useState(0);
  return (
    <PageBoundary
      key={attempt}
      onRetry={() => {
        // lazy는 실패를 기억한다. 다시 받으려면 새로 만든다.
        setPage(() => lazy(load ?? loadPinPage));
        setAttempt((n) => n + 1);
      }}
      onClose={props.onClose}
    >
      <Suspense
        fallback={
          <section className="card">
            <p className="faint" role="status">
              페이지를 불러오는 중이에요.
            </p>
          </section>
        }
      >
        <Page {...props} />
      </Suspense>
    </PageBoundary>
  );
}

class PageBoundary extends Component<
  { onRetry: () => void; onClose: () => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <section className="card" aria-label="핀 페이지">
        <div role="alert">
          <strong>페이지를 불러오지 못했어요.</strong>
          <p className="sub">
            인터넷 연결을 확인하고 다시 시도해 주세요. 계속 안 되면 화면을 새로
            고쳐 주세요.
          </p>
        </div>
        <div className="row">
          <button
            type="button"
            className="btn primary"
            onClick={this.props.onRetry}
          >
            다시 시도
          </button>
          <button type="button" className="btn" onClick={this.props.onClose}>
            닫기
          </button>
        </div>
      </section>
    );
  }
}
