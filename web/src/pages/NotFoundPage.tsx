import { Link } from "react-router";
import { TopBar } from "../components/ui";
import "./statePages.css";

/** 없는 페이지(W53). 모르는 주소와 없는 여행이 여기로 온다 */
export function NotFoundPage() {
  return (
    <div className="page state-page">
      <TopBar />
      <main className="state-main not-found">
        <LostMap />
        <div className="not-found-text">
          <span className="chip">404</span>
          <h1>길을 잃은 것 같아요</h1>
          <p>찾는 페이지가 없어요. 주소가 바뀌었거나 지워졌을 수 있어요.</p>
        </div>
        <div className="state-actions">
          <Link to="/" className="btn primary">
            내 여행으로 가기
          </Link>
        </div>
      </main>
    </div>
  );
}

/** 점선 길 끝에서 물음표 핀이 기운 그림. 시안 W53의 지도 그림을 그대로 옮겼다 */
function LostMap() {
  return (
    <svg
      className="lost-map"
      width="440"
      height="280"
      viewBox="0 0 440 280"
      aria-hidden="true"
    >
      <rect x="0" y="0" width="440" height="280" rx="20" fill="#EAEFF3" />
      <path
        d="M0 210C70 196 140 224 210 204S330 170 380 150S430 110 440 100L440 260A20 20 0 01420 280L20 280A20 20 0 010 260Z"
        fill="#CFE1F2"
      />
      <path d="M40 120C60 100 110 100 124 120S90 152 40 120Z" fill="#DCEBD6" />
      <path d="M300 50C330 34 380 40 384 64S330 90 300 50Z" fill="#DCEBD6" />
      <g fill="none" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round">
        <path d="M0 70L440 50" />
        <path d="M150 0L166 220" />
        <path d="M300 0L280 180" />
        <path d="M0 170L320 140" />
      </g>
      <path
        d="M0 116C120 108 220 126 440 96"
        fill="none"
        stroke="#F3DCA6"
        strokeWidth="9"
      />
      <path
        d="M70 196C110 176 100 150 140 150S190 186 214 160S206 110 236 106"
        fill="none"
        stroke="#5B6370"
        strokeWidth="2.5"
        strokeDasharray="2 8"
        strokeLinecap="round"
      />
      <circle
        cx="70"
        cy="196"
        r="6"
        fill="#fff"
        stroke="#5B6370"
        strokeWidth="2.5"
      />
      <g transform="translate(250 92) rotate(14)">
        <ellipse cx="0" cy="44" rx="16" ry="5" fill="#1A1D23" opacity=".15" />
        <path
          d="M0 -40C-18 -40 -30 -27 -30 -10C-30 12 0 40 0 40S30 12 30 -10C30 -27 18 -40 0 -40Z"
          fill="#fff"
          stroke="#2563EB"
          strokeWidth="4"
        />
        <path
          d="M-8 -16C-8 -22 -4 -25 1 -25S9 -21 9 -16C9 -10 1 -9 1 -3"
          fill="none"
          stroke="#2563EB"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="1" cy="6" r="2.6" fill="#2563EB" />
      </g>
      <g fill="none" stroke="#5B6370" strokeWidth="2.5" strokeLinecap="round">
        <path d="M296 70l8-6" />
        <path d="M300 84l10 0" />
        <path d="M292 56l4-9" />
      </g>
    </svg>
  );
}
