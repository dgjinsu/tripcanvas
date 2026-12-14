import { Avatar } from "../components/ui";
import type { AwarenessLike } from "./awareness";
import "./presence.css";
import { usePresentPeople } from "./usePresence";

/** 접속 중인 사람 아바타. 한 사람이 여러 기기로 들어와도 한 번만 보여 준다(결정 0009) */
export function PresenceAvatars({ awareness }: { awareness: AwarenessLike }) {
  const people = usePresentPeople(awareness);
  if (people.length === 0) {
    return null;
  }
  return (
    <ul className="presence-avatars" aria-label="접속 중인 사람">
      {people.map((person) => {
        const name = person.isMe ? `${person.nickname} (나)` : person.nickname;
        return (
          <li key={person.id} title={name}>
            <Avatar nickname={person.nickname} color={person.color} />
            <span className="visually-hidden">{name}</span>
          </li>
        );
      })}
    </ul>
  );
}
