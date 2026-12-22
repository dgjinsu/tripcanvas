import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/mantine/style.css";
import { useCreateBlockNote } from "@blocknote/react";
import {
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";
import type { Address, Participant, Place } from "../api/endpoints";
import type { Category, Pin } from "../collab/pins";
import { pageFragment, pageHasContent } from "../collab/pinPage";
import { CloseButton } from "../components/ui";
import type { LatLng } from "../geo/latLng";
import { setPresenceField } from "../presence/awareness";
import { createPagePeopleStore } from "../presence/pageEditors";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { createPhotoFiles, type PhotoFiles } from "../photos/photoFiles";
import { usePageConnection } from "../realtime/usePageConnection";
import type { PinLocated } from "../tripMap/pinViews";
import { undoKeyAction } from "../tripMap/undoKeys";
import { DATA_PHOTO_BLOCKED } from "./dataPhotos";
import {
  pageEditorOptions,
  type PageCursorExtension,
} from "./pageEditorOptions";
import { osmPlaceUrl } from "../places/worldPlaceSearch";
import { useOverseas } from "../tripMap/overseasContext";
import { pinMapLink, phoneHref } from "./pageFacts";
import { PageTemplatePicker } from "./PageTemplatePicker";
import "./pinPage.css";

/** 참여자 목록에 내가 아직 없을 때 쓰는 이름표 */
const UNKNOWN_ME = { nickname: "알 수 없는 사람", color: "#3B424D" };

/**
 * 핀 페이지(F-06, 시안 W42-PinPage). 핀마다 문서 `page:{여행 id}:{핀 id}`를 열 때만 연결하고, 닫으면 끊는다(결정 0028).
 * 머리의 주소·전화·카카오맵 링크는 그 화면의 메모리 값으로 그때그때 보여 준다. 페이지 문서에 쓰지 않는다(결정 0007).
 * 본문은 BlockNote 기본 블록과 사진 블록이다. 사진은 API를 거쳐 올리고, 토큰으로 받아 보여 준다(결정 0034).
 */
export function PinPage({
  tripId,
  documentName,
  token,
  pin,
  label,
  place,
  located,
  canEdit,
  me,
  tripDoc,
  participants,
  findAddress,
  onBack,
  onClose,
}: {
  tripId: string;
  /** `pageDocumentName(여행 id, 핀 id)`로 지은 이름 */
  documentName: string;
  token: string;
  pin: Pin;
  label: string;
  place: Place | null;
  located: PinLocated;
  canEdit: boolean;
  me: Participant | null;
  /** 여행 문서. 저장한 틀을 읽고 쓴다(결정 0101). 없으면 정해진 틀만 보인다 */
  tripDoc?: Y.Doc | null;
  /** 틀을 저장한 사람의 이름을 찾는다 */
  participants?: readonly Participant[];
  findAddress: (latlng: LatLng) => Promise<Address>;
  onBack: () => void;
  onClose: () => void;
}) {
  const id = useId();
  // 편집 권한일 때만 이 기기에 저장한다(결정 0015).
  const { state, connection } = usePageConnection(documentName, token, canEdit);
  // 이 기기에 저장본이 있어야 서버보다 먼저 띄운다. 빈 저장본이면 씨앗만 보고 쓰게 되어 글이 사라질 수 있다(결정 0028).
  const savedHere =
    connection !== null && state.localLoaded && pageHasContent(connection.doc);
  const ready = state.status === "synced" || savedHere;
  // 한 번 띄운 편집기는 연결이 끊겨도 내리지 않는다. 끊긴 동안 쓴 글은 다시 연결되면 합쳐진다.
  const [shown, setShown] = useState<TripConnection | null>(null);
  if (connection !== null && ready && shown !== connection) {
    setShown(connection);
  }
  const editorConnection = shown === connection ? shown : null;
  const awareness = connection?.awareness as unknown as Awareness | null;
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photos = useMemo(
    () => createPhotoFiles(tripId, token, setPhotoError),
    [tripId, token],
  );
  // 페이지를 닫으면 사진을 그린 blob 주소를 놓는다. 그 뒤에도 쓸 수 있어서 StrictMode가 다시 붙여도 된다.
  useEffect(() => () => photos.dispose(), [photos]);

  // 여행 문서와 같은 참여자 값을 연결하자마자 싣는다. 편집기가 뜨기 전에도 같이 보는 사람에 나온다(결정 0028).
  useEffect(() => {
    if (awareness && me) {
      setPresenceField(awareness, "participant", {
        id: me.id,
        nickname: me.nickname,
        color: me.color,
      });
    }
  }, [awareness, me]);

  return (
    <section
      className="card pin-page"
      aria-labelledby={`${id}-title`}
      onKeyDown={(event) => {
        // 페이지 안의 버튼에서 누른 되돌리기가 창으로 올라가 여행 문서를 되돌리지 않게 한다.
        // 편집 칸 안의 되돌리기는 편집기가 먼저 받는다.
        if (undoKeyAction(event.nativeEvent) !== null) {
          event.stopPropagation();
        }
      }}
    >
      <div className="pin-page-bar">
        <button type="button" className="btn small" onClick={onBack}>
          카드로
        </button>
        {awareness && <PagePeople awareness={awareness} meId={me?.id ?? ""} />}
        <CloseButton onClick={onClose} />
      </div>
      <h2 id={`${id}-title`} className="pin-page-title">
        {label}
      </h2>
      <PageFacts
        pin={pin}
        label={label}
        place={place}
        located={located}
        findAddress={findAddress}
      />
      <PageStatus state={state} savedHere={savedHere} />
      {photoError && (
        <p className="pin-page-status" role="alert">
          {photoError}{" "}
          <button
            type="button"
            className="btn small"
            onClick={() => setPhotoError(null)}
          >
            닫기
          </button>
        </p>
      )}
      {editorConnection ? (
        <PageEditor
          key={documentName}
          connection={editorConnection}
          editable={canEdit && !state.readOnly}
          synced={state.status === "synced"}
          category={pin.category}
          canUpload={canEdit}
          photos={photos}
          onPhotoError={setPhotoError}
          me={me}
          tripDoc={tripDoc ?? null}
          participants={participants}
        />
      ) : (
        state.status !== "rejected" && (
          <p className="faint">페이지를 불러오는 중이에요.</p>
        )
      )}
    </section>
  );
}

const STATUS_TEXT: Partial<Record<ConnectionState["status"], string>> = {
  disconnected: "연결이 끊겼어요. 다시 연결하는 중이에요.",
  unavailable: "서버가 페이지를 열지 못했어요. 다시 시도하는 중이에요.",
  rejected: "이 페이지를 열 수 없어요. 여행 화면을 새로 고쳐 주세요.",
};

function PageStatus({
  state,
  savedHere,
}: {
  state: ConnectionState;
  savedHere: boolean;
}) {
  const text = STATUS_TEXT[state.status];
  if (text === undefined) {
    return null;
  }
  return (
    <p className="pin-page-status" role="status">
      {text}
      {savedHere && state.status !== "rejected" && (
        <> 이 기기에 저장된 내용은 그대로 있어요.</>
      )}
    </p>
  );
}

/** 같이 이 페이지를 연 사람. 편집기에 글자 위치가 있으면 "편집 중"이다 */
function PagePeople({
  awareness,
  meId,
}: {
  awareness: Awareness;
  meId: string;
}) {
  const store = useMemo(
    () => createPagePeopleStore(awareness, meId),
    [awareness, meId],
  );
  const people = useSyncExternalStore(store.subscribe, store.getSnapshot);
  if (people.length === 0) {
    return <span className="pin-page-people" />;
  }
  return (
    <ul className="pin-page-people" aria-label="같이 보는 사람">
      {people.map((person) => (
        <li key={person.id} style={{ color: person.color }}>
          <i style={{ background: person.color }} aria-hidden="true" />
          {person.nickname} {person.editing ? "편집 중" : "보는 중"}
        </li>
      ))}
    </ul>
  );
}

function PageEditor({
  connection,
  editable,
  synced,
  category,
  canUpload,
  photos,
  onPhotoError,
  me,
  tripDoc,
  participants,
}: {
  connection: TripConnection;
  editable: boolean;
  /** 서버와 맞췄다. 맞추기 전에는 남이 쓴 글이 있는지 몰라서 틀 고르기를 보이지 않는다 */
  synced: boolean;
  category: Category;
  /** 보기 권한이면 false다. 사진 패널에 올리기 탭을 두지 않는다 */
  canUpload: boolean;
  photos: PhotoFiles;
  /** 사진을 넣지 못했을 때의 글을 보여 준다. 렌더마다 같은 함수여야 한다 */
  onPhotoError: (message: string) => void;
  me: Participant | null;
  tripDoc: Y.Doc | null;
  participants: readonly Participant[] | undefined;
}) {
  // Hocuspocus 공급자의 접속 상태는 y-protocols의 Awareness다. 연결 객체는 쓰는 것만 적은 인터페이스로 들고 있다.
  const awareness = connection.awareness as unknown as Awareness | null;
  const who = me ?? UNKNOWN_ME;

  const editor = useCreateBlockNote(
    pageEditorOptions(
      pageFragment(connection.doc),
      { name: who.nickname, color: who.color },
      awareness,
      {
        resolveFileUrl: photos.resolveFileUrl,
        onDataPhotoBlocked: () => onPhotoError(DATA_PHOTO_BLOCKED),
        ...(canUpload ? { uploadFile: photos.uploadFile } : {}),
      },
    ),
    [connection, photos, canUpload, onPhotoError],
  );

  // 편집기를 띄운 뒤에 참여자 목록이 오면 커서 이름표를 고친다.
  useEffect(() => {
    const cursor = editor.getExtension("yCursor") as unknown as
      PageCursorExtension | undefined;
    cursor?.updateUser({ name: who.nickname, color: who.color });
  }, [editor, who.nickname, who.color]);

  return (
    <div className="pin-page-editor">
      <BlockNoteView editor={editor} editable={editable} theme="light" />
      {editable && synced && (
        <PageTemplatePicker
          editor={editor}
          doc={connection.doc}
          category={category}
          tripDoc={tripDoc}
          me={me}
          {...(participants ? { participants } : {})}
        />
      )}
    </div>
  );
}

type AddressState =
  | { key: string; status: "done"; text: string }
  | { key: string; status: "error" };

/** 주소·전화·카카오맵 링크. 카카오 핀은 다시 찾은 장소, 직접 핀은 좌표로 찾은 주소를 쓴다(결정 0007) */
function PageFacts({
  pin,
  label,
  place,
  located,
  findAddress,
}: {
  pin: Pin;
  label: string;
  place: Place | null;
  located: PinLocated;
  findAddress: (latlng: LatLng) => Promise<Address>;
}) {
  const position = pin.kind === "dropped" ? pin.position : null;
  const key = position ? `${String(position.lat)},${String(position.lng)}` : "";
  const [address, setAddress] = useState<AddressState | null>(null);

  useEffect(() => {
    if (!position) {
      return;
    }
    let active = true;
    findAddress(position).then(
      (found) =>
        active &&
        setAddress({
          key,
          status: "done",
          text: found.roadAddress ?? found.address ?? "주소가 없는 곳이에요",
        }),
      () => active && setAddress({ key, status: "error" }),
    );
    return () => {
      active = false;
    };
    // position은 key로 본다. 같은 자리면 다시 찾지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, findAddress]);

  let addressText: string;
  if (pin.kind === "kakao") {
    addressText = place
      ? (place.roadAddress ?? place.address ?? "주소가 없어요")
      : located === "loading"
        ? "찾는 중이에요"
        : "위치를 찾지 못함";
  } else if (!position) {
    addressText =
      pin.slot?.choice === null ? "아직 정하지 않았어요" : "위치를 찾지 못함";
  } else if (address?.key !== key) {
    addressText = "찾는 중이에요";
  } else {
    addressText =
      address.status === "error" ? "주소를 찾지 못했어요" : address.text;
  }
  const phone = pin.kind === "kakao" ? (place?.phone ?? null) : null;
  const tel = phoneHref(phone);
  const link = pinMapLink(pin, place, label, useOverseas());
  const osm = pin.kind === "dropped" ? pin.osm : undefined;

  return (
    <dl className="pin-facts pin-page-facts">
      <dt>주소</dt>
      <dd>{addressText}</dd>
      {phone && (
        <>
          <dt>전화</dt>
          <dd>{tel ? <a href={tel}>{phone}</a> : phone}</dd>
        </>
      )}
      {link && (
        <>
          <dt>{link.site}</dt>
          <dd>
            <a href={link.href} target="_blank" rel="noreferrer noopener">
              {link.site}에서 보기
            </a>
          </dd>
        </>
      )}
      {osm && (
        <>
          <dt>OpenStreetMap</dt>
          <dd>
            <a
              href={osmPlaceUrl(osm)}
              target="_blank"
              rel="noreferrer noopener"
            >
              OpenStreetMap에서 보기
            </a>
          </dd>
        </>
      )}
    </dl>
  );
}
