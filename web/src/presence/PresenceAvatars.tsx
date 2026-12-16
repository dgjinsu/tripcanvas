import { Avatar } from "../components/ui";
import type { AwarenessLike } from "./awareness";
import "./presence.css";
import { usePresentPeople } from "./usePresence";

/**
 * 접속 중인 사람 아바타. 한 사람이 여러 기기로 들어와도 한 번만 보여 준다(결정 0009).
 * `onFollow`가 있으면 남의 아바타를 눌러 그 사람의 지도를 따라간다(결정 0048).
 */
export function PresenceAvatars({
  awareness,
  followingId = null,
  onFollow,
}: {
  awareness: AwarenessLike;
  /** 지금 따라가는 참여자 id */
  followingId?: string | null;
  onFollow?: (participantId: string) => void;
}) {
  const people = usePresentPeople(awareness);
  if (people.length === 0) {
    return null;
  }
  return (
    <ul className="presence-avatars" aria-label="접속 중인 사람">
      {people.map((person) => {
        const name = person.isMe ? `${person.nickname} (나)` : person.nickname;
        const avatar = (
          <Avatar nickname={person.nickname} color={person.color} />
        );
        if (person.isMe || !onFollow) {
          return (
            <li key={person.id} title={name}>
              {avatar}
              <span className="visually-hidden">{name}</span>
            </li>
          );
        }
        const label = `${name} 화면 따라가기`;
        return (
          <li key={person.id}>
            <button
              type="button"
              className="presence-follow"
              title={label}
              aria-pressed={followingId === person.id}
              onClick={() => onFollow(person.id)}
            >
              {avatar}
              <span className="visually-hidden">{label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
