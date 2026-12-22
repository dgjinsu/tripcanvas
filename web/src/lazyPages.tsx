import type { ComponentType, ReactNode } from "react";
import { ChunkLoader } from "./components/ChunkLoader";
import { LazyChunk } from "./components/lazyChunk";
import { Loading, Notice, TopBar } from "./components/ui";

// 경로마다 화면 코드를 따로 받는다(결정 0110). 첫 화면(`/`)과 없는 페이지만 앱 묶음에 둔다.
// 여기 있는 컴포넌트는 같은 이름의 화면을 처음 그릴 때 그 코드를 받는다.
// 서비스 워커가 빌드 결과를 모두 받아 두므로, 한 번 연 기기에서는 인터넷이 없어도 열린다(결정 0077).

function RouteShell({ children }: { children: ReactNode }) {
  return (
    <div className="page">
      <TopBar />
      <main className="content">{children}</main>
    </div>
  );
}

function RouteLoader({ page }: { page: LazyChunk<object> }) {
  return (
    <ChunkLoader
      chunk={page}
      props={{}}
      loading={
        <RouteShell>
          <Loading label="화면을 불러오는 중이에요." />
        </RouteShell>
      }
      failed={(retry) => (
        <RouteShell>
          <Notice tone="warn">
            <span>
              화면을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해
              주세요. 계속 안 되면 화면을 새로 고쳐 주세요.
            </span>
            <button type="button" className="btn" onClick={retry}>
              다시 시도
            </button>
          </Notice>
        </RouteShell>
      )}
    />
  );
}

function page(load: () => Promise<ComponentType>): LazyChunk<object> {
  return new LazyChunk(load);
}

// 경로 이름 차례로 둔다. 빌드가 화면 CSS를 이 차례로 묶고, 개발 서버도 이 차례로 받는다(`devStyleOrder.ts`).
const demo = page(() => import("./demo/DemoPage").then((m) => m.DemoPage));
const help = page(() => import("./help/HelpPage").then((m) => m.HelpPage));
const privacy = page(() =>
  import("./legal/PrivacyPage").then((m) => m.PrivacyPage),
);
const terms = page(() => import("./legal/TermsPage").then((m) => m.TermsPage));
const account = page(() =>
  import("./pages/AccountPage").then((m) => m.AccountPage),
);
const join = page(() => import("./pages/JoinPage").then((m) => m.JoinPage));
const recap = page(() => import("./pages/RecapPage").then((m) => m.RecapPage));
const share = page(() => import("./pages/SharePage").then((m) => m.SharePage));
const trip = page(() => import("./pages/TripPage").then((m) => m.TripPage));

export function TripPage() {
  return <RouteLoader page={trip} />;
}

export function JoinPage() {
  return <RouteLoader page={join} />;
}

export function SharePage() {
  return <RouteLoader page={share} />;
}

export function DemoPage() {
  return <RouteLoader page={demo} />;
}

export function RecapPage() {
  return <RouteLoader page={recap} />;
}

export function AccountPage() {
  return <RouteLoader page={account} />;
}

export function TermsPage() {
  return <RouteLoader page={terms} />;
}

export function PrivacyPage() {
  return <RouteLoader page={privacy} />;
}

export function HelpPage() {
  return <RouteLoader page={help} />;
}
