import { useId, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { Participant, Trip } from "../api/endpoints";
import { Avatar } from "../components/ui";
import {
  formatNightsDays,
  formatTiming,
  formatTripDates,
  tripTiming,
  tripToday,
} from "../trip/tripList";

/** 카드에 그리는 아바타 수. 나머지는 사람 수로만 알린다 */
const SHOWN_PEOPLE = 5;

/** 내 여행 목록의 카드 한 장. 제목, 기간, 지역, 장소 수, 참여자(시안 규칙 W02-Trips) */
export function TripCard({
  trip,
  now,
  pinCount,
  participants,
}: {
  trip: Trip;
  /** 지금(밀리초). 오늘은 여행지의 시간대로 센다(결정 0095) */
  now: number;
  /** 모르면 넘기지 않는다. 초대받은 여행은 장소 수를 받지 않는다 */
  pinCount?: number;
  participants: readonly Participant[];
}) {
  const today = tripToday(trip, now);
  const timing = tripTiming(trip.startDate, trip.endDate, today);
  const names = participants.map((p) => p.nickname).join(", ");
  return (
    <Link
      className={timing.kind === "past" ? "trip-item past" : "trip-item"}
      to={`/trips/${trip.id}`}
    >
      <span className="row spread head-row">
        <strong>{trip.title}</strong>
        <span
          className={`chip${timing.kind === "past" ? "" : timing.kind === "ongoing" ? " ok" : " accent"}`}
        >
          {formatTiming(timing)}
        </span>
      </span>
      <span className="sub">
        {formatTripDates(trip.startDate, trip.endDate, today)} ·{" "}
        {formatNightsDays(trip.startDate, trip.endDate)}
      </span>
      <span className="row spread trip-foot">
        <span className="sub">
          {trip.region}
          {pinCount !== undefined && ` · 장소 ${pinCount}곳`}
        </span>
        {participants.length > 0 && (
          <span className="row trip-people">
            <span
              className="avatars"
              role="img"
              aria-label={`참여자: ${names}`}
            >
              {participants.slice(0, SHOWN_PEOPLE).map((p) => (
                <Avatar key={p.id} nickname={p.nickname} color={p.color} />
              ))}
            </span>
            <span className="faint">{participants.length}명</span>
          </span>
        )}
      </span>
    </Link>
  );
}

interface SectionProps<T extends Trip> {
  /** 지금(밀리초). 나누는 쪽과 같은 값을 넘긴다 */
  now: number;
  /** 목록 이름 앞에 붙인다. 예: "내가 만든 여행" */
  label: string;
  card: (trip: T) => { pinCount?: number; participants: Participant[] };
  /** 카드 아래에 두는 단추. 카드가 링크라서 안에 넣지 않는다 */
  action?: (trip: T) => ReactNode;
}

/**
 * 다가오는 여행과 지난 여행을 나눠 카드로 보여 준다.
 * 보관한 여행(결정 0108)은 맨 아래에 접어 두고, 제목 단추로 편다.
 */
export function TripSections<T extends Trip>({
  trips,
  nested = false,
  ...props
}: SectionProps<T> & {
  trips: { upcoming: T[]; past: T[]; archived?: T[] };
  /** 다른 제목 아래에 들어가면 한 단계 낮은 제목을 쓴다 */
  nested?: boolean;
}) {
  const Heading = nested ? "h3" : "h2";
  const archived = trips.archived ?? [];
  return (
    <>
      {(
        [
          ["다가오는 여행", trips.upcoming],
          ["지난 여행", trips.past],
        ] as const
      ).map(
        ([title, list]) =>
          list.length > 0 && (
            <section key={title} className="trip-section">
              <Heading className="section-title">{title}</Heading>
              <TripList title={title} list={list} {...props} />
            </section>
          ),
      )}
      {archived.length > 0 && (
        <ArchivedSection Heading={Heading} list={archived} {...props} />
      )}
    </>
  );
}

const ARCHIVED_TITLE = "보관한 여행";

/** 보관한 여행. 처음에는 접혀 있다. 펴고 접는 것은 이 화면에서만 기억한다 */
function ArchivedSection<T extends Trip>({
  Heading,
  list,
  ...props
}: SectionProps<T> & { Heading: "h2" | "h3"; list: T[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className="trip-section archived-trips">
      <Heading className="section-title">
        <button
          type="button"
          className="archive-toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="archive-caret" aria-hidden="true" />
          {ARCHIVED_TITLE}
          <span className="count">{list.length}</span>
        </button>
      </Heading>
      <TripList
        id={id}
        title={ARCHIVED_TITLE}
        list={list}
        hidden={!open}
        {...props}
      />
    </section>
  );
}

function TripList<T extends Trip>({
  id,
  title,
  list,
  hidden = false,
  now,
  label,
  card,
  action,
}: SectionProps<T> & {
  id?: string;
  title: string;
  list: T[];
  hidden?: boolean;
}) {
  return (
    <ul
      id={id}
      className="trip-list"
      aria-label={`${label}: ${title}`}
      hidden={hidden}
    >
      {list.map((trip) => (
        <li key={trip.id}>
          <TripCard trip={trip} now={now} {...card(trip)} />
          {action && <div className="trip-actions">{action(trip)}</div>}
        </li>
      ))}
    </ul>
  );
}
