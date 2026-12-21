import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { Notice, TopBar } from "../components/ui";
import { readSharedContent } from "../share/sharedText";
import { ShareFlow } from "../share/ShareFlow";
import { SharePhotosFlow } from "../share/SharePhotosFlow";

/**
 * 휴대폰의 공유하기로 받은 링크와 사진을 후보로 넣는 화면(F-11, 시안 M09-Share, 결정 0039, 0083).
 * 매니페스트의 share_target은 `POST /share`다. 서비스 워커가 받아 이 주소로 다시 연다.
 * - 글과 링크: `/share?title=...&text=...&url=...`
 * - 사진: `/share?photos={받은 id}`
 * - 서비스 워커 없이 Nginx가 받았을 때: `/share?failed=1`
 */
export function SharePage() {
  const [params] = useSearchParams();
  const photos = params.get("photos");
  const failed = params.has("failed");
  const query = params.toString();
  const shared = useMemo(
    () => readSharedContent(new URLSearchParams(query)),
    [query],
  );
  if (photos !== null) {
    // 사진을 새로 공유받으면 처음부터 다시 한다.
    return <SharePhotosFlow key={photos} id={photos} />;
  }
  // 다른 링크를 새로 공유받으면 처음부터 다시 한다.
  return shared === null ? (
    <ShareGuide failed={failed} />
  ) : (
    <ShareFlow key={query} shared={shared} />
  );
}

/**
 * 받은 링크 없이 열었을 때. 공유하는 방법을 알린다.
 * `failed`면 공유를 받았지만 읽지 못했다. 설치한 앱을 한 번도 열지 않아 서비스 워커가 없을 때다
 */
function ShareGuide({ failed }: { failed: boolean }) {
  return (
    <div className="page">
      <TopBar />
      <main className="content narrow">
        <h1 className="page-title">
          {failed ? "공유받은 것을 읽지 못했어요" : "공유받은 링크가 없어요"}
        </h1>
        {failed && (
          <Notice tone="warn">
            트립캔버스를 한 번 연 뒤 다시 공유해 주세요.
          </Notice>
        )}
        <p className="sub">
          다른 앱에서 본 링크나 사진을 여행의 후보로 바로 넣을 수 있어요.
        </p>
        <section className="card" aria-labelledby="share-android">
          <h2 id="share-android" className="section-title">
            안드로이드 Chrome
          </h2>
          <p className="sub">
            Chrome 메뉴에서 홈 화면에 추가해 설치해 주세요. 그다음 다른 앱에서
            공유하기를 누르고 트립캔버스를 골라 주세요. 사진을 보내면 찍은 곳에
            후보를 넣어요.
          </p>
        </section>
        <section className="card" aria-labelledby="share-ios">
          <h2 id="share-ios" className="section-title">
            아이폰
          </h2>
          <p className="sub">
            아이폰에서는 공유 목록에 나오지 않아요. 링크를 복사한 뒤 여행 화면의
            붙여넣기에 넣어 주세요. 사진은 붙여넣기의 사진으로 넣기로 골라
            주세요.
          </p>
        </section>
        <Link to="/" className="btn primary">
          내 여행으로 가기
        </Link>
      </main>
    </div>
  );
}
