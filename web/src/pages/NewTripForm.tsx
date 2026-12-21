import { createTrip, type CreatedTrip } from "../api/endpoints";
import { TripForm } from "../components/TripForm";
import { DOMESTIC } from "../trip/countries";

/** 여행 만들기(F-01). 제목, 시작·끝 날짜, 나라, 지역을 받는다(결정 0088). */
export function NewTripForm({
  autoFocus,
  canCancel,
  onCancel,
  onCreated,
}: {
  /** 단추를 눌러 연 폼이면 첫 칸에 초점을 둔다 */
  autoFocus: boolean;
  canCancel: boolean;
  onCancel: () => void;
  onCreated: (created: CreatedTrip) => void;
}) {
  return (
    <TripForm
      heading="새 여행 만들기"
      initial={{
        title: "",
        startDate: "",
        endDate: "",
        region: "",
        country: DOMESTIC,
        timeZone: "",
      }}
      submitLabel="여행 만들기"
      sendingLabel="만드는 중이에요"
      errorContext="createTrip"
      autoFocus={autoFocus}
      canCancel={canCancel}
      onCancel={onCancel}
      submit={async (values) => onCreated(await createTrip(values))}
    />
  );
}
