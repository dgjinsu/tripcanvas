import type { ReactNode } from "react";
import { Link } from "react-router";
import type { Trip } from "../api/endpoints";
import { Avatar } from "../components/ui";
import type { AwarenessLike } from "../presence/awareness";
import { usePresentPeople } from "../presence/usePresence";
import { formatShortRange } from "../trip/days";
import type { SheetSize } from "./mobileSheet";
import type { SheetDrag } from "./useSheetDrag";

// 휴대폰 화면(F-10)에만 그리는 조각. 배치는 tripMap.css의 '휴대폰 배치'가 한다(결정 0035).

/** 머리줄에 보여 줄 아바타 수. 넘으면 +N으로 줄인다 */
const TOP_AVATARS = 3;

/** 지도 위 머리줄. 뒤로 가기, 여행 제목과 짧은 기간, 접속 중인 사람(누르면 참여자) */
export function MobileTopBar({
  trip,
  awareness,
  bell,
  peopleLabel,
  peopleOpen,
  onPeople,
}: {
  trip: Trip;
  awareness: AwarenessLike | null;
  /** 새 소식 단추(결정 0067) */
  bell: ReactNode;
  /** `초대`나 `참여자`. 데스크톱 단추와 같은 글이다 */
  peopleLabel: string;
  peopleOpen: boolean;
  onPeople: () => void;
}) {
  return (
    <div className="mobile-topbar">
      <Link className="mobile-fab" to="/" aria-label="내 여행 목록으로">
        <BackIcon />
      </Link>
      <div className="mobile-title">
        <strong>{trip.title}</strong>
        <span className="faint">
          {formatShortRange(trip.startDate, trip.endDate)}
        </span>
      </div>
      {bell}
      <button
        type="button"
        className="mobile-people"
        aria-expanded={peopleOpen}
        onClick={onPeople}
      >
        {awareness && <PresentStack awareness={awareness} />}
        <span className="mobile-people-label">{peopleLabel}</span>
      </button>
    </div>
  );
}

/** 접속 중인 사람을 겹친 아바타로. 버튼 안이라 목록 대신 글로 이름을 단다 */
function PresentStack({ awareness }: { awareness: AwarenessLike }) {
  const people = usePresentPeople(awareness);
  if (people.length === 0) {
    return null;
  }
  const shown = people.slice(0, TOP_AVATARS);
  const more = people.length - shown.length;
  return (
    <span className="avatars">
      {shown.map((person) => (
        <Avatar
          key={person.id}
          nickname={person.nickname}
          color={person.color}
        />
      ))}
      {more > 0 && <span className="av more">+{more}</span>}
      <span className="visually-hidden">
        {`접속 중 ${people.length}명: ${people
          .map((p) => (p.isMe ? `${p.nickname} (나)` : p.nickname))
          .join(", ")}.`}
      </span>
    </span>
  );
}

/**
 * 아래 시트 손잡이. 누르면 접거나 펴고, 위아래로 끌어 크기를 바꾼다.
 * 키보드로 누르면(Enter, Space) 접거나 편다.
 */
export function SheetHandle({
  size,
  onSize,
  handlers,
}: {
  size: SheetSize;
  onSize: (size: SheetSize) => void;
  /** `useSheetDrag`의 포인터 처리 */
  handlers: SheetDrag["handlers"];
}) {
  return (
    <button
      type="button"
      className="sheet-handle"
      aria-label={size === "collapsed" ? "시트 펼치기" : "시트 접기"}
      aria-expanded={size === "expanded"}
      {...handlers}
      onClick={(event) => {
        // 손가락·마우스 누르기는 포인터 처리에서 끝났다. 키보드 누르기만 여기서 받는다.
        if (event.detail === 0) {
          onSize(size === "collapsed" ? "expanded" : "collapsed");
        }
      }}
    >
      <span aria-hidden="true" />
    </button>
  );
}

/** 시트 위 오른쪽의 `+`. 장소 검색을 화면 가득 연다 */
export function MobileAddButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="mobile-add"
      aria-label="장소 검색해서 추가"
      onClick={onClick}
    >
      <svg
        width="26"
        height="26"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        aria-hidden="true"
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
    </button>
  );
}

/** 화면 가득 여는 검색의 56px 머리줄. 왼쪽에 지도로 돌아가기 */
export function MobileScreenHead({
  title,
  onBack,
}: {
  title: string;
  onBack: () => void;
}) {
  return (
    <div className="mobile-screen-head">
      <button
        type="button"
        className="mobile-back"
        aria-label="지도로 돌아가기"
        onClick={onBack}
      >
        <BackIcon />
      </button>
      <h2>{title}</h2>
    </div>
  );
}

function BackIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      aria-hidden="true"
    >
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}
