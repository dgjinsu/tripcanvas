import { useFocusHandoff } from "../components/useFocusHandoff";
import { useState } from "react";
import type { Participant, Trip } from "../api/endpoints";
import type { Role } from "../auth/participantToken";
import { Dialog } from "../components/Dialog";
import { TripForm } from "../components/TripForm";
import { Notice } from "../components/ui";
import { hasFinalConsonant } from "../text/korean";
import { isOverseas, tripCountry } from "../trip/countries";
import {
  chosenZone,
  mergeTripEdit,
  sameTripValues,
  type TripFormValues,
} from "../trip/tripForm";
import { CopyTripDialog, type CopySource } from "../tripCopy/CopyTripDialog";
import { isArchived } from "../trip/tripList";
import { ArchiveSection } from "./ArchiveSection";
import { describeImpact, type PeriodImpact } from "./periodEdit";
import { InviteLinkRow, MemberList } from "./TripSharing";
import { inviteCodeOf, ROLE_LABELS, type OwnerTools } from "./tripManage";
import { useAsyncAction } from "./useAsyncAction";

const ROLES: Role[] = ["EDIT", "VIEW"];

/**
 * 여행 설정(시안 W43, 결정 0036).
 * 편집 권한이면 기본 정보(제목, 기간, 지역)를 고친다(결정 0033).
 * 만든 사람에게는 참여자, 링크 관리, 보관(결정 0108), 복사해서 새 여행(결정 0079), 여행 지우기가 더 있다.
 */
export function TripSettingsDialog({
  trip,
  participants,
  meId,
  onlineIds,
  onSave,
  impactOf,
  owner,
  copySource = { status: "loading" },
  onClose,
}: {
  trip: Trip;
  participants: readonly Participant[];
  meId: string;
  onlineIds: ReadonlySet<string>;
  /** 편집 권한이면 있다. 실패하면 던진다 */
  onSave?: (values: TripFormValues) => Promise<void>;
  impactOf?: (values: TripFormValues) => PeriodImpact | null;
  owner: OwnerTools | null;
  /** 복사할 여행 문서. 만든 사람에게만 쓴다 */
  copySource?: CopySource;
  onClose: () => void;
}) {
  const [copying, setCopying] = useState(false);
  if (owner && copying) {
    return (
      <CopyTripDialog
        trip={trip}
        source={copySource}
        onClose={onClose}
        onCopy={owner.copyTrip}
      />
    );
  }
  return (
    <Dialog
      title="여행 설정"
      // 편집 권한이면 바로 아래 제목 칸에 같은 글이 있다.
      {...(onSave ? {} : { sub: trip.title })}
      onClose={onClose}
      className="settings-dialog"
    >
      {onSave && (
        <BasicSection
          trip={trip}
          onSave={onSave}
          onDone={onClose}
          {...(impactOf ? { impactOf } : {})}
        />
      )}
      {owner && (
        <>
          <section className="dialog-section" aria-label="참여자">
            <MemberList
              participants={participants}
              meId={meId}
              onlineIds={onlineIds}
              onRemove={owner.removeParticipant}
            />
          </section>
          <LinkSection owner={owner} />
          <ArchiveSection archived={isArchived(trip)} owner={owner} />
          <section className="dialog-section" aria-label="복사">
            <div className="row spread">
              <span>
                장소와 동선을 그대로 두고 새 여행을 만들어요. 표와 댓글은 옮기지
                않아요.
              </span>
              <button
                type="button"
                className="btn"
                onClick={() => setCopying(true)}
              >
                복사해서 새 여행
              </button>
            </div>
          </section>
          <DangerSection tripTitle={trip.title} owner={owner} />
        </>
      )}
    </Dialog>
  );
}

/** 제목, 기간, 지역. 폼을 연 뒤 남이 고친 칸은 내가 바꾸지 않았으면 지금 값으로 보낸다(결정 0033) */
function BasicSection({
  trip,
  onSave,
  impactOf,
  onDone,
}: {
  trip: Trip;
  onSave: (values: TripFormValues) => Promise<void>;
  impactOf?: (values: TripFormValues) => PeriodImpact | null;
  onDone: () => void;
}) {
  const current: TripFormValues = {
    title: trip.title,
    startDate: trip.startDate,
    endDate: trip.endDate,
    region: trip.region,
    country: tripCountry(trip),
    timeZone: chosenZone(trip),
  };
  // 폼을 연 때의 값. 다이얼로그를 여는 동안 그대로 둔다.
  const [opened] = useState<TripFormValues>(current);
  const changedByOthers = !sameTripValues(opened, current);
  return (
    <TripForm
      className="settings-form"
      heading="기본"
      initial={opened}
      submitLabel="저장"
      sendingLabel="저장하는 중이에요"
      errorContext="updateTrip"
      canCancel={false}
      daysText={(days) => `Day ${days}개`}
      onCancel={onDone}
      submit={async (values) => {
        await onSave(mergeTripEdit(opened, values, current));
        onDone();
      }}
      note={(values) => {
        const impact = impactOf?.(mergeTripEdit(opened, values, current));
        const lines = impact ? describeImpact(impact) : [];
        return (
          <>
            {changedByOthers && (
              <Notice>
                설정을 연 뒤 다른 사람이 여행 정보를 바꿨어요. 내가 고친 칸만
                저장하고 나머지는 바뀐 값을 그대로 둬요.
              </Notice>
            )}
            {values.country !== opened.country && (
              <p className="faint">
                나라를 바꾸면 모두의 지도와 장소 검색이 바뀌어요. 넣은 장소는
                그대로 둬요.
                {isOverseas(values) &&
                  " 카카오에서 찾은 장소는 해외 지도에 위치가 보이지 않아요."}
              </p>
            )}
            {values.country === opened.country &&
              values.timeZone !== opened.timeZone && (
                <p className="faint">
                  시간대를 바꾸면 모두의 오늘 Day와 내보낸 캘린더의 시각이
                  바뀌어요. 적어 둔 시각은 그대로 현지 시각이에요.
                </p>
              )}
            {values.startDate !== opened.startDate && (
              <p className="faint">
                Day 번호는 그대로예요. Day마다 날짜만 바뀌어요.
              </p>
            )}
            {lines.length > 0 && (
              <Notice tone="warn">
                {lines.map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </Notice>
            )}
          </>
        );
      }}
    />
  );
}

/** 링크 관리. 새로 만들면 이전 링크가 막힌다. 끄면 그 링크로 아무도 들어오지 못한다 */
function LinkSection({ owner }: { owner: OwnerTools }) {
  const action = useAsyncAction("manage");
  return (
    <section className="dialog-section" aria-label="링크 관리">
      <div className="row">
        <h3 className="section-title">링크 관리</h3>
        <span className="sub small">새로 만들면 이전 링크는 막혀요</span>
      </div>
      {ROLES.map((role) => {
        const code = inviteCodeOf(owner.invites, role);
        const name = ROLE_LABELS[role].name;
        return (
          <InviteLinkRow
            key={role}
            role={role}
            code={code}
            actions={
              <>
                {code !== null && (
                  <button
                    type="button"
                    className="btn"
                    aria-label={`${name} 링크 새로 만들기`}
                    disabled={action.busy}
                    onClick={() =>
                      void action.run(() => owner.renewInvite(role))
                    }
                  >
                    새로 만들기
                  </button>
                )}
                <label className="switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={code !== null}
                    disabled={action.busy}
                    aria-label={`${name} 링크 켜기`}
                    onChange={(event) => {
                      const on = event.target.checked;
                      void action.run(() =>
                        on ? owner.renewInvite(role) : owner.closeInvite(role),
                      );
                    }}
                  />
                  <span aria-hidden="true">
                    {code !== null ? "켜짐" : "꺼짐"}
                  </span>
                </label>
              </>
            }
          />
        );
      })}
      {action.error !== null && <Notice tone="danger">{action.error}</Notice>}
    </section>
  );
}

/** 여행 지우기. 한 번 더 묻고, 되돌릴 수 없다고 알린다 */
function DangerSection({
  tripTitle,
  owner,
}: {
  tripTitle: string;
  owner: OwnerTools;
}) {
  const [asking, setAsking] = useState(false);
  const action = useAsyncAction("manage");
  const [zone, handoff] = useFocusHandoff<HTMLElement>();
  return (
    <section
      ref={zone}
      className="dialog-section danger-zone"
      aria-label="위험 구역"
    >
      <h3 className="section-title danger-title">위험 구역</h3>
      <div className="row spread">
        <span>여행을 지우면 모든 참여자에게서 사라져요. 되돌릴 수 없어요.</span>
        {!asking && (
          <button
            type="button"
            className="btn danger"
            data-focus-next
            onClick={() => {
              handoff();
              setAsking(true);
            }}
          >
            여행 삭제
          </button>
        )}
      </div>
      {asking && (
        <div
          className="confirm-box"
          role="group"
          aria-label="여행 삭제 확인"
          tabIndex={-1}
          data-focus-next
        >
          <strong>
            ‘{tripTitle}’{hasFinalConsonant(tripTitle) ? "을" : "를"} 지울까요?
          </strong>
          <span>핀, 동선, 투표, 핀 페이지와 초대 링크가 모두 지워져요.</span>
          <span>접속 중인 사람의 화면도 바로 닫혀요.</span>
          <div className="row">
            <button
              type="button"
              className="btn danger"
              disabled={action.busy}
              onClick={() => void action.run(owner.deleteTrip)}
            >
              {action.busy ? "지우는 중이에요" : "지우기"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={action.busy}
              onClick={() => {
                handoff();
                setAsking(false);
              }}
            >
              취소
            </button>
          </div>
        </div>
      )}
      {action.error !== null && <Notice tone="danger">{action.error}</Notice>}
    </section>
  );
}
