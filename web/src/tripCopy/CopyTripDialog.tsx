import type * as Y from "yjs";
import type { Trip } from "../api/endpoints";
import { Dialog } from "../components/Dialog";
import { TripForm } from "../components/TripForm";
import { Loading, Notice } from "../components/ui";
import type { TripFormValues } from "../trip/tripForm";
import { copyFormValues, copyNotes } from "./copyTrip";

/** 복사할 여행 문서. 서버와 맞춘 뒤에만 복사한다. 기기 저장본만으로는 남이 고친 것이 빠질 수 있다 */
export type CopySource =
  | { status: "loading" }
  | { status: "ready"; doc: Y.Doc }
  | { status: "error"; message: string };

/**
 * 복사해서 새 여행(결정 0079). 제목, 기간, 지역을 고르게 하고 `onCopy`에 넘긴다.
 * 새 여행을 만들고 그리로 가는 것은 `onCopy`가 한다(`copyTrip.ts`). 실패하면 던진다.
 */
export function CopyTripDialog({
  trip,
  source,
  onClose,
  onCopy,
}: {
  trip: Trip;
  source: CopySource;
  onClose: () => void;
  onCopy: (doc: Y.Doc, values: TripFormValues) => Promise<void>;
}) {
  return (
    <Dialog
      title="복사해서 새 여행"
      sub={trip.title}
      onClose={onClose}
      className="copy-dialog"
    >
      {source.status === "loading" && (
        <Loading label="복사할 여행을 불러오는 중이에요." />
      )}
      {source.status === "error" && (
        <Notice tone="warn">{source.message}</Notice>
      )}
      {source.status === "ready" && (
        <TripForm
          className="settings-form"
          heading="새 여행"
          initial={copyFormValues(trip)}
          submitLabel="복사해서 만들기"
          sendingLabel="만드는 중이에요"
          errorContext="createTrip"
          canCancel
          autoFocus
          onCancel={onClose}
          submit={(values) => onCopy(source.doc, values)}
          note={(values) => {
            const { lines, warnings } = copyNotes(source.doc, trip, values);
            return (
              <>
                {lines.map((line) => (
                  <p key={line} className="faint">
                    {line}
                  </p>
                ))}
                {warnings.length > 0 && (
                  <Notice tone="warn">
                    {warnings.map((line) => (
                      <span key={line}>{line}</span>
                    ))}
                  </Notice>
                )}
              </>
            );
          }}
        />
      )}
    </Dialog>
  );
}
