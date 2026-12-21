import { useId, useState } from "react";
import { deleteAccount, type TripSummary } from "../api/endpoints";
import { errorMessage } from "../api/errorMessages";
import { Dialog } from "../components/Dialog";
import { Notice } from "../components/ui";

/**
 * 탈퇴를 한 번 더 묻는다(결정 0089). 무엇이 지워지고 무엇이 남는지 보여 준다.
 * 다른 사람과 함께 쓰는 여행은 이름과 사람 수를 따로 보여 준다.
 */
export function WithdrawDialog({
  trips,
  onClose,
  onWithdrawn,
}: {
  /** 내가 만든 여행. 탈퇴하면 모두 지워진다 */
  trips: readonly TripSummary[];
  onClose: () => void;
  onWithdrawn: () => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shared = trips.filter((trip) => trip.participants.length > 1);

  const withdraw = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
    } catch (failure) {
      setError(errorMessage(failure, "account"));
      setBusy(false);
      return;
    }
    onWithdrawn();
  };

  return (
    <Dialog
      title="탈퇴할까요?"
      sub="되돌릴 수 없어요."
      className="withdraw-dialog"
      onClose={() => {
        if (!busy) {
          onClose();
        }
      }}
    >
      <section className="withdraw-part" aria-labelledby={`${id}-gone`}>
        <h3 id={`${id}-gone`} className="section-title">
          지워지는 것
        </h3>
        <ul className="withdraw-list">
          {trips.length > 0 ? (
            <>
              <li>
                내가 만든 여행 {trips.length}개. 안의 장소, 동선, 투표, 핀
                페이지, 댓글도 함께 지워져요.
              </li>
              <li>올린 사진. 저장소에서는 한 시간쯤 뒤에 지워져요.</li>
              <li>초대 링크와 여행 기록 링크. 바로 열리지 않아요.</li>
            </>
          ) : (
            <li>내가 만든 여행은 없어요.</li>
          )}
          <li>카카오 계정과 트립캔버스의 연결</li>
        </ul>
      </section>

      {shared.length > 0 && (
        <section
          className="notice warn withdraw-shared"
          aria-labelledby={`${id}-shared`}
        >
          <h3 id={`${id}-shared`} className="section-title">
            다른 사람과 함께 쓰는 여행도 지워져요
          </h3>
          <ul className="withdraw-list">
            {shared.map((trip) => (
              <li key={trip.id}>
                <strong>{trip.title}</strong> · 나 말고{" "}
                {trip.participants.length - 1}명
              </li>
            ))}
          </ul>
          <p>함께 쓰던 사람의 화면에서도 바로 사라져요.</p>
          <p>남기고 싶은 일정은 먼저 여행 화면의 ‘내보내기’로 받아 두세요.</p>
        </section>
      )}

      <section className="withdraw-part" aria-labelledby={`${id}-kept`}>
        <h3 id={`${id}-kept`} className="section-title">
          남는 것
        </h3>
        <p className="sub">
          초대받아 들어간 여행은 그대로예요. 그 여행에 남긴 이름과 장소도
          남아요.
        </p>
        <p className="sub">빼려면 그 여행에서 ‘여행에서 나가기’를 눌러요.</p>
      </section>

      {error !== null && <Notice tone="danger">{error}</Notice>}
      <div className="row withdraw-actions">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          취소
        </button>
        <button
          type="button"
          className="btn danger"
          disabled={busy}
          onClick={() => void withdraw()}
        >
          {busy ? "탈퇴하는 중이에요" : "탈퇴하기"}
        </button>
      </div>
    </Dialog>
  );
}
