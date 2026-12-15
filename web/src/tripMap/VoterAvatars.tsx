import type { Participant } from "../api/endpoints";
import { Avatar } from "../components/ui";

/** 목록에 아직 없는 참여자. 목록을 다시 받는 동안 잠깐 보인다(결정 0008) */
const UNKNOWN = { nickname: "?", color: "#5B6370" };

/** 참여자 id로 닉네임과 색을 찾는다. 없으면 물음표다 */
export function VoterAvatars({
  ids,
  participants,
  max = 4,
}: {
  ids: readonly string[];
  participants: readonly Participant[];
  max?: number;
}) {
  if (ids.length === 0) {
    return null;
  }
  const people = ids.map(
    (id) => participants.find((p) => p.id === id) ?? UNKNOWN,
  );
  const names = people.map((p) => p.nickname).join(", ");
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span
      className="avatars voter-avatars"
      role="img"
      aria-label={`투표한 사람: ${names}`}
      title={names}
    >
      {shown.map((p, i) => (
        <Avatar key={i} nickname={p.nickname} color={p.color} />
      ))}
      {rest > 0 && <span className="voter-more">+{rest}</span>}
    </span>
  );
}
