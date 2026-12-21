import type { ReactNode } from "react";

const line = {
  width: 22,
  height: 22,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

const STEPS: { title: string; text: string; icon: ReactNode }[] = [
  {
    title: "장소 모으기",
    text: "검색하거나 링크를 붙여 넣으면 지도에 후보로 모여요.",
    icon: (
      <svg {...line}>
        <path d="M12 21s-7-7.4-7-12a7 7 0 0114 0c0 4.6-7 12-7 12z" />
        <path d="M12 6.5v5M9.5 9h5" />
      </svg>
    ),
  },
  {
    title: "투표로 정하기",
    text: "가고 싶은 곳에 투표하고 갈 곳을 확정해요.",
    icon: (
      <svg {...line}>
        <rect x="4" y="4" width="16" height="16" rx="4" />
        <path d="M8 12.5l3 3 5-6.5" />
      </svg>
    ),
  },
  {
    title: "날짜별 동선 짜기",
    text: "끌어서 순서를 바꾸고 방문 시각을 적어요.",
    icon: (
      <svg {...line}>
        <circle cx="6" cy="18" r="2.5" />
        <circle cx="18" cy="6" r="2.5" />
        <path d="M8.5 18H15a3 3 0 000-6H9a3 3 0 010-6h6.5" />
      </svg>
    ),
  },
];

/** 첫 화면에서 무엇을 하는 곳인지 알리는 세 걸음 */
export function LandingSteps() {
  return (
    <ol className="landing-steps" aria-label="여행을 같이 짜는 순서">
      {STEPS.map(({ title, text, icon }) => (
        <li key={title}>
          <span className="landing-step-icon">{icon}</span>
          <div>
            <strong>{title}</strong>
            <p className="sub">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
