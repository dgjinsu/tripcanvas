import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { TopBar } from "../components/ui";
import { readSharedContent } from "../share/sharedText";
import { ShareFlow } from "../share/ShareFlow";

/**
 * 휴대폰의 공유하기로 받은 링크를 후보로 넣는 화면(F-11, 시안 M09-Share, 결정 0039).
 * 매니페스트의 share_target이 `/share?title=...&text=...&url=...`로 연다.
 */
export function SharePage() {
  const [params] = useSearchParams();
  const query = params.toString();
  const shared = useMemo(
    () => readSharedContent(new URLSearchParams(query)),
    [query],
  );
  // 다른 링크를 새로 공유받으면 처음부터 다시 한다.
  return shared === null ? (
    <ShareGuide />
  ) : (
    <ShareFlow key={query} shared={shared} />
  );
}

/** 받은 링크 없이 열었을 때. 공유하는 방법을 알린다 */
function ShareGuide() {
  return (
    <div className="page">
      <TopBar />
      <main className="content narrow">
        <h1 className="page-title">공유받은 링크가 없어요</h1>
        <p className="sub">
          다른 앱에서 본 링크를 여행의 후보로 바로 넣을 수 있어요.
        </p>
        <section className="card" aria-labelledby="share-android">
          <h2 id="share-android" className="section-title">
            안드로이드 Chrome
          </h2>
          <p className="sub">
            Chrome 메뉴에서 홈 화면에 추가해 설치해 주세요. 그다음 다른 앱에서
            공유하기를 누르고 트립캔버스를 골라 주세요.
          </p>
        </section>
        <section className="card" aria-labelledby="share-ios">
          <h2 id="share-ios" className="section-title">
            아이폰
          </h2>
          <p className="sub">
            아이폰에서는 공유 목록에 나오지 않아요. 링크를 복사한 뒤 여행 화면의
            붙여넣기에 넣어 주세요.
          </p>
        </section>
        <Link to="/" className="btn primary">
          내 여행으로 가기
        </Link>
      </main>
    </div>
  );
}
