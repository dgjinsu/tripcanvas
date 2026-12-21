import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import {
  getPublicRecap,
  recapPhotoUrl,
  type PublicRecap,
} from "../api/endpoints";
import { isApiError } from "../api/client";
import { errorMessage } from "../api/errorMessages";
import { Loading, Notice, TopBar } from "../components/ui";
import { RecapView } from "../recap/RecapView";
import "./statePages.css";

type Loaded =
  | { kind: "loading" }
  | { kind: "ok"; recap: PublicRecap }
  | { kind: "gone" }
  | { kind: "error"; message: string };

/**
 * 이 페이지에서만 머리에 둘 메타. 검색 엔진에 올리지 않고, 나가는 요청의 Referer에 링크를 싣지 않는다.
 * 운영에서는 Nginx가 같은 머리글을 붙인다(결정 0082). 개발 서버와 머리글을 지우는 중간 서버를 위해 한 번 더 둔다.
 */
function usePrivatePageMeta(title: string | null) {
  useEffect(() => {
    const metas = [
      ["robots", "noindex, nofollow, noarchive"],
      ["referrer", "strict-origin"],
    ].map(([name, content]) => {
      const meta = document.createElement("meta");
      meta.name = name!;
      meta.content = content!;
      document.head.appendChild(meta);
      return meta;
    });
    return () => metas.forEach((meta) => meta.remove());
  }, []);
  useEffect(() => {
    if (title === null) {
      return;
    }
    const before = document.title;
    document.title = `${title} · 여행 기록`;
    return () => {
      document.title = before;
    };
  }, [title]);
}

/**
 * 링크로 여는 여행 기록(`/recap/{토큰}`, 결정 0082). 로그인하지 않는다.
 * API 서버가 저장한 요약만 읽는다. 여행 문서와 실시간 서버에 잇지 않는다.
 */
export function RecapPage() {
  const { token = "" } = useParams();
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  usePrivatePageMeta(loaded.kind === "ok" ? loaded.recap.title : null);

  useEffect(() => {
    let active = true;
    getPublicRecap(token).then(
      (recap) => active && setLoaded({ kind: "ok", recap }),
      (error: unknown) => {
        if (!active) {
          return;
        }
        if (isApiError(error) && error.status === 404) {
          setLoaded({ kind: "gone" });
        } else if (isApiError(error) && error.status === 429) {
          setLoaded({
            kind: "error",
            message: "잠깐 많이 열었어요. 조금 뒤에 다시 열어 주세요.",
          });
        } else {
          setLoaded({ kind: "error", message: errorMessage(error) });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="page recap-page">
      <TopBar />
      <main className="recap-main">
        {loaded.kind === "loading" && <Loading label="기록을 여는 중이에요." />}
        {loaded.kind === "ok" && (
          <RecapView
            recap={loaded.recap}
            photoSrc={(id) => recapPhotoUrl(token, id)}
          />
        )}
        {loaded.kind === "gone" && (
          <div className="recap-gone">
            <span className="chip">404</span>
            <h1>열 수 없는 기록이에요</h1>
            <p className="sub">
              만든 사람이 링크를 껐거나 주소가 틀렸어요. 만든 사람에게 새 링크를
              받아 주세요.
            </p>
          </div>
        )}
        {loaded.kind === "error" && (
          <Notice tone="danger">{loaded.message}</Notice>
        )}
        <footer className="recap-foot sub small">
          트립캔버스에서 함께 짠 여행이에요.{" "}
          <Link to="/demo">견본 여행 둘러보기</Link>
        </footer>
      </main>
    </div>
  );
}
