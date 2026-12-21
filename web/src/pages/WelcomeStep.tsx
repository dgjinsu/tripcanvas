import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router";
import type { Me } from "../api/endpoints";
import { SiteFooter } from "../components/SiteFooter";
import { Avatar, TopBar } from "../components/ui";
import { OWNER_COLOR } from "../trip/colors";
import "./signup.css";

/** 그림의 지도 바탕. 물과 길만 그린다 */
function MapBase({ children }: { children?: ReactNode }) {
  return (
    <svg viewBox="0 0 280 150" preserveAspectRatio="xMidYMid slice">
      <path
        d="M0 110C60 100 120 120 170 100S240 80 280 70L280 150L0 150Z"
        fill="#CFE1F2"
      />
      <path
        d="M0 50L280 40M90 0L100 150M200 0L190 150"
        stroke="#fff"
        strokeWidth="4"
        fill="none"
      />
      {children}
    </svg>
  );
}

/** 투표 단추의 체크 */
function Check() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      aria-hidden="true"
    >
      <path d="M4 12l5 5L20 6" />
    </svg>
  );
}

/** 후보 핀: 흰 동그라미에 회색 테두리 */
function CandidatePin({ x, y }: { x: number; y: number }) {
  return (
    <circle cx={x} cy={y} r="11" fill="#fff" stroke="#6B7280" strokeWidth="2" />
  );
}

/** 동선 핀: Day 2 색으로 채운 동그라미에 번호 */
function RoutePin({ x, y, n }: { x: number; y: number; n: number }) {
  return (
    <g>
      <circle
        cx={x}
        cy={y}
        r="12"
        fill="#C2410C"
        stroke="#fff"
        strokeWidth="2"
      />
      <text
        x={x}
        y={y + 4}
        textAnchor="middle"
        fontSize="12"
        fontWeight="700"
        fill="#fff"
      >
        {n}
      </text>
    </g>
  );
}

const STEPS: { title: string; text: string; art: ReactNode }[] = [
  {
    title: "장소 모으기",
    text: "가고 싶은 곳을 검색해서 지도에 넣어요. 블로그 링크를 붙여 넣어도 돼요.",
    art: (
      <MapBase>
        <CandidatePin x={64} y={54} />
        <CandidatePin x={154} y={76} />
        <circle
          cx={224}
          cy={42}
          r="11"
          fill="#fff"
          stroke="#2563EB"
          strokeWidth="2"
          strokeDasharray="4 3"
        />
        <path d="M224 36v12M218 42h12" stroke="#2563EB" strokeWidth="2.4" />
      </MapBase>
    ),
  },
  {
    title: "투표로 정하기",
    text: "같이 가는 사람들이 가고 싶은 곳에 투표해요. 표를 보고 갈 곳을 확정해요.",
    art: (
      <div className="welcome-votes">
        <div className="welcome-vote">
          <strong>흰여울문화마을</strong>
          <span className="welcome-vote-count">2표</span>
          <span className="welcome-vote-button voted">
            <Check />
            투표함
          </span>
        </div>
        <div className="welcome-vote">
          <strong>감천문화마을</strong>
          <span className="welcome-vote-count">1표</span>
          <span className="welcome-vote-button">
            <Check />
            투표
          </span>
        </div>
      </div>
    ),
  },
  {
    title: "동선 짜기",
    text: "확정한 곳을 날짜별로 나눠요. 끌어서 순서를 바꾸면 거리가 바로 보여요.",
    art: (
      <MapBase>
        <path
          d="M54 44L134 92L224 40"
          fill="none"
          stroke="#C2410C"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <RoutePin x={54} y={44} n={1} />
        <RoutePin x={134} y={92} n={2} />
        <RoutePin x={224} y={40} n={3} />
      </MapBase>
    ),
  },
];

/**
 * 처음 동의한 바로 뒤에 한 번 보여 주는 환영 화면(결정 0093, 시안 W07-Onboarding).
 * 기록을 따로 두지 않는다. 새로 고치거나 다른 화면에 다녀오면 내 여행 목록이 나온다.
 */
export function WelcomeStep({
  me,
  onNewTrip,
}: {
  me: Me;
  /** 내 여행 목록으로 가서 여행 만들기 칸을 연다 */
  onNewTrip: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);

  // 동의 단추가 사라졌다. 화면 읽기 프로그램이 새 제목부터 읽게 한다.
  useEffect(() => {
    title.current?.focus();
  }, []);

  return (
    <div className="page">
      <TopBar
        end={
          <Link
            to="/account"
            className="account-link"
            aria-label={`${me.nickname}님 계정`}
          >
            <Avatar nickname={me.nickname} color={OWNER_COLOR} />
            <span>{me.nickname}님</span>
          </Link>
        }
      />
      <main className="content welcome">
        <div className="welcome-head">
          <h1 className="page-title" ref={title} tabIndex={-1}>
            {me.nickname}님, 환영해요
          </h1>
          <p className="lead">트립캔버스는 이렇게 세 걸음으로 써요.</p>
        </div>

        <ol className="welcome-steps" aria-label="트립캔버스를 쓰는 세 걸음">
          {STEPS.map(({ title: stepTitle, text, art }, index) => (
            <li key={stepTitle}>
              <div className="welcome-art" aria-hidden="true">
                {art}
              </div>
              <div className="welcome-step-title">
                <span className="welcome-num" aria-hidden="true">
                  {index + 1}
                </span>
                <strong>{stepTitle}</strong>
              </div>
              <p className="sub">{text}</p>
            </li>
          ))}
        </ol>

        <div className="welcome-actions">
          <button type="button" className="btn primary" onClick={onNewTrip}>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            새 여행 만들기
          </button>
          <Link className="btn" to="/demo">
            견본 여행 둘러보기
          </Link>
        </div>
        <p className="faint welcome-foot">
          쓰는 방법은 <Link to="/help">도움말</Link>에 더 있어요.
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
