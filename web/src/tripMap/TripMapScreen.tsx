import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import type { Participant, Place, Trip } from "../api/endpoints";
import {
  addComment,
  canDeleteComment,
  deleteComment,
  type PinComment,
} from "../collab/comments";
import { addCandidates } from "../collab/candidates";
import { commentPushRequest } from "../collab/commentPush";
import {
  confirmLodging,
  lodgingStates,
  unconfirmLodging,
  type LodgingState,
} from "../collab/lodging";
import { setBudget } from "../collab/budget";
import { addExpense, deleteExpense, updateExpense } from "../collab/expenses";
import {
  confirmPayment,
  deletePayment,
  recordPayment,
} from "../collab/payments";
import {
  addPackingItem,
  addPackingItems,
  deletePackingItem,
  editPackingItem,
  movePackingItem,
  observeLocalChanges,
  setPacked,
  setPackingAssignee,
} from "../collab/packing";
import { readPackingChecks } from "../collab/packingChecks";
import {
  createDroppedPin,
  createPin,
  deletePin,
  movePin,
  renamePin,
  setPinCategory,
  setPinMemo,
  setPinPrice,
  pinPlaceKey,
  type Category,
  type Pin,
  type PinWriteContext,
} from "../collab/pins";
import {
  canFillSlot,
  chooseForSlot,
  clearSlotChoice,
  createSlot,
  setSlotPick,
} from "../collab/slots";
import { setCandidatesVoteEnd, setSlotVoteEnd } from "../collab/voteEnds";
import {
  addPlaceToDay,
  confirmPin,
  moveStop,
  placePin,
  setPinDay,
  unconfirmPin,
} from "../collab/route";
import { restorePin } from "../collab/deletedPins";
import { setLegTime } from "../collab/legTimes";
import { setDayStart, setPinArriveAt, setPinStay } from "../collab/schedule";
import { reorderDay } from "../collab/tidy";
import { createTripUndo, type TripUndo } from "../collab/undo";
import { unvote, vote } from "../collab/votes";
import type { TripFormValues } from "../trip/tripForm";
import { periodImpact } from "./periodEdit";
import { ALL_TAB, CANDIDATES_TAB, shownTab, tripTabNumbers } from "./tabKeys";
import { ExportDialog } from "../export/ExportDialog";
import { RecapDialog } from "../recap/RecapDialog";
import { isLatLng, type LatLng } from "../geo/latLng";
import { CircleLayer } from "../map/CircleLayer";
import type { CircleView } from "../map/mapCircles";
import { LineLayer } from "../map/LineLayer";
import { MapCanvas } from "../map/MapCanvas";
import { PinLayer } from "../map/PinLayer";
import type { PinCluster } from "../map/pinClusters";
import { loadKakaoMap } from "../map/kakaoMapView";
import { loadWorldMap } from "../map/loadWorldMap";
import {
  sameView,
  type FitPadding,
  type MapLoader,
  type MapView,
  type MapViewState,
} from "../map/mapView";
import { CursorChat } from "../presence/CursorChat";
import { CursorLayer } from "../presence/CursorLayer";
import { PresenceAvatars } from "../presence/PresenceAvatars";
import { setPresenceField } from "../presence/awareness";
import { pinDragHandlers } from "../presence/senders";
import { useMapPresence, useOnlineIds } from "../presence/usePresence";
import { createPlaceResolver } from "../places/placeResolver";
import { createTripArea } from "../places/tripArea";
import { createWorldArea } from "../places/worldArea";
import { hasHangul, NO_KAKAO_SEARCH } from "../places/worldPlaceSearch";
import { placePinInput } from "../places/placePin";
import { DOMESTIC, overseasView, tripCountry } from "../trip/countries";
import { countryCurrency } from "../trip/currencies";
import { deviceOffset, tripTimeZone } from "../trip/timeZones";
import { formatVoteEnd } from "../trip/voteEnd";
import {
  createPlaceSearchBox,
  type PlaceSearchState,
} from "../places/placeSearchBox";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { dayColor } from "../trip/dayColors";
import { pageDocumentName } from "../trip/links";
import {
  dayCount,
  formatDate,
  nightText,
  tripDays,
  type TripDay,
} from "../trip/days";
import { CandidatesTab } from "./CandidatesTab";
import { DecisionPanel } from "./DecisionPanel";
import {
  buildDecisions,
  byVotes,
  openCount,
  placeInRoute,
  slotOptions,
  slotTitle,
} from "./decisions";
import { DayAdd } from "./DayAdd";
import { SlotCandidates, type SlotActions } from "./SlotCandidates";
import { SlotPicker } from "./SlotPicker";
import { ConnectionBadge } from "./ConnectionBadge";
import { LedgerPanel, type LedgerActions } from "./LedgerPanel";
import { ledgerPeople } from "./ledgerViews";
import { PackingPanel, type PackingActions } from "./PackingPanel";
import { packingPeople } from "./packingViews";
import { PastePanel } from "./PastePanel";
import { readPhotoFile } from "../photos/photoExif";
import {
  createPhotoReview,
  isPhotoDone,
  isPhotoRowReady,
  photoRowToPin,
} from "../photos/photoReview";
import {
  createPasteReview,
  isPasteDone,
  isRowReady,
  rowToPin,
} from "./pasteReview";
import { DayRoute, GripIcon } from "./DayRoute";
import { DaySchedule } from "./DaySchedule";
import { DayTidy } from "./DayTidy";
import { DayTravel, type WriteLegTime } from "./DayTravel";
import { LodgingPanel } from "./LodgingPanel";
import {
  MobileAddButton,
  MobileScreenHead,
  MobileTopBar,
  SheetHandle,
} from "./MobileChrome";
import {
  daySummary,
  isPinClear,
  mobileEdgeInsets,
  mobileLayer,
  mobilePinPadding,
  sheetFitPadding,
  toolbarHint,
  type SheetSize,
} from "./mobileSheet";
import {
  countComments,
  createCommentDrafts,
  createCommentsSeenStore,
  isUnread,
} from "./commentsSeen";
import {
  buildLodgingRows,
  DEFAULT_LODGING_RADIUS,
  lodgingCircles,
  radiusMeters,
  routeCenter,
  type LodgingRadius,
} from "./lodgingViews";
import { FocusPanel } from "./FocusPanel";
import { FollowFrame, FollowStatus } from "./FollowStatus";
import { InviteDialog } from "./InviteDialog";
import { TripSettingsDialog } from "./TripSettingsDialog";
import type { LeaveFlow, LeaveTool, OwnerTools } from "./tripManage";
import { createPanelFocus } from "./panelFocus";
import { createPinLink, revealLinkedRow } from "./pinLink";
import { PinLinkContext } from "./pinLinkContext";
import { PinCard } from "./PinCard";
import { PinComments } from "./PinComments";
import { PinPageLoader } from "./PinPageLoader";
import { SearchBox } from "./SearchBox";
import { DeletedPanel } from "./DeletedPanel";
import { deletedLabel } from "./deletedViews";
import { NewsBell } from "./NewsBell";
import { readNews } from "./newsEvents";
import { NewsPanel } from "./NewsPanel";
import { PushSettings } from "./PushSettings";
import { realPushBrowser, resyncPush } from "../push/pushDevice";
import { useNews } from "./useNews";
import { StartGuide } from "./StartGuide";
import { TripHeader } from "./TripHeader";
import { TripOverview } from "./TripOverview";
import { TripTabs } from "./TripTabs";
import { shouldShowStartGuide } from "./emptyTrip";
import { TripBoard } from "./TripBoard";
import { ShortcutHelp, ShortcutHelpButton } from "./ShortcutHelp";
import { isDialogOpen } from "./shortcutKeys";
import { PanelStatus, TripStatus } from "./TripStatus";
import {
  buildCandidateRows,
  buildPinViews,
  watchedPins,
  buildRowsFor,
  canFitEarly,
  CENTER_PIN_ID,
  drawablePositions,
  foundPlace,
  isPreviewPinId,
  pinLabel,
  pinLocated,
  placesSettled,
  type PinRow,
} from "./pinViews";
import { scheduleInput } from "./scheduleViews";
import {
  createBudgetStore,
  createDayStartsStore,
  createLegTimesStore,
  createLodgingStore,
  createDeletedPinsStore,
  createExpensesStore,
  createPaymentsStore,
  createSavedTemplatesStore,
  createPackingStore,
  createPinsStore,
  createPlaceLookupStore,
  createRemotePinStore,
  createRouteStore,
  createCommentsStore,
  createCandidatesVoteEndStore,
  createVotesStore,
  type Store,
} from "./stores";
import { neighborsAt, stepNeighbors, type RouteDropTarget } from "./routeDrag";
import {
  buildRouteLines,
  dayPositions,
  dayPlan,
  knownMeters,
  planLegs,
  planSegments,
} from "./routeViews";
import { tidyLine } from "./tidyViews";
import { TodayPanel, TodaySwitch } from "./TodayPanel";
import { createVisitedStore } from "./todayVisited";
import { createTravelTimeStore } from "./travelTimeStore";
import { createRateBook } from "./rateBook";
import { createApiServices, type TripServices } from "./tripServices";
import { TripScreenContexts } from "./TripScreenContexts";
import { createPlaceDetailsStore } from "../places/placeDetails";
import { todayDayNumber, type SheetMode } from "./todayViews";
import "./tripMap.css";
import { isTextTarget, undoKeyAction, type UndoAction } from "./undoKeys";
import { useCursorChat } from "./useCursorChat";
import { useFollow } from "./useFollow";
import { useIsMobile } from "./useIsMobile";
import { SCROLL_COLUMN, useEdgeScroll } from "./useEdgeScroll";
import { useRouteDrag } from "./useRouteDrag";
import { useShortcuts } from "./useShortcuts";
import { useSheetDrag } from "./useSheetDrag";
import { useToday } from "./useToday";
import { useVoteCut } from "./useVoteClock";
import { VoteEndBox } from "./VoteEndBox";
import {
  isPast,
  isVoteEnded,
  placeVoteEnds,
  voteEndTimes,
} from "./voteEndViews";

type Panel =
  /** `time`이 있으면 방문 시각 칸에 초점을 준다. 누를 때마다 다른 수다 */
  | { type: "pin"; id: string; time?: number }
  | { type: "page"; id: string }
  /** 초대와 참여자 다이얼로그(W05) */
  | { type: "people" }
  /** 여행 설정 다이얼로그(W43) */
  | { type: "settings" }
  /** 일정 내보내기 다이얼로그(결정 0065) */
  | { type: "export" }
  /** 여행 기록 다이얼로그(결정 0082) */
  | { type: "recap" }
  /**
   * 숙소 비교에서 열면 줄마다 처음 고를 카테고리가 숙소다.
   * `peek`이면 휴대폰에서 줄의 `지도`를 눌러 패널을 가리고 지도를 보는 중이다. 패널은 그대로 둔다
   */
  | { type: "paste"; category?: Category; peek?: true }
  | { type: "lodging" }
  /** 준비물 목록(결정 0060) */
  | { type: "packing" }
  /** 공동 가계부(결정 0064) */
  | { type: "ledger" }
  /** 정할 것 목록(결정 0062) */
  | { type: "decisions" }
  /** 새 소식(결정 0067) */
  | { type: "news" }
  /** 지운 장소(결정 0078) */
  | { type: "deleted" }
  | null;

/** 지도를 처음 맞출 때 핀 둘레에 둘 여백(px) */
const FIT_PADDING = 80;

/** 지도를 맞출 때 비울 자리. 왼쪽 카드가 지도 위에 떠 있으면 그만큼 더 비운다. 붙어 있으면 덮지 않는다 */
function besideCard(card: HTMLElement | null, map: HTMLElement): FitPadding {
  const covered = card
    ? card.getBoundingClientRect().right - map.getBoundingClientRect().left
    : 0;
  return {
    top: FIT_PADDING,
    right: FIT_PADDING,
    bottom: FIT_PADDING,
    left: FIT_PADDING + Math.max(0, covered),
  };
}
/** 검색 결과를 눌렀을 때 이 레벨보다 넓게 보고 있으면 이 레벨로 확대한다 */
const FOCUS_LEVEL = 4;
/** 핀이 없을 때 여행 지역을 보여 주는 레벨 */
const REGION_LEVEL = 8;
/** 댓글이 없는 핀. 렌더마다 같은 배열이어야 읽은 표시가 다시 돌지 않는다 */
const NO_PIN_COMMENTS: readonly PinComment[] = [];
/** 숙소 비교를 닫았을 때의 원. 렌더마다 같은 배열이라 원 층이 다시 그리지 않는다 */
const NO_CIRCLES: readonly CircleView[] = [];

/** 되돌리기 안내를 보여 주는 시간 */
const UNDO_NOTE_MS = 4000;
/** 저장본으로 열었는데 카카오 지도 SDK를 받지 못했을 때 지도 자리의 글(결정 0077) */
const OFFLINE_MAP_NOTE =
  "인터넷이 없어 지도를 띄우지 못했어요. 동선은 일정 목록에서 봐요.";

/**
 * 여행 지도 화면(M3). 지도가 화면을 채우고 카드가 그 위에 뜬다(design-rules.md의 B안).
 * 핀은 여행 문서에 바로 쓰고, 커서·선택·끄는 위치는 접속 상태로만 보낸다(docs/realtime.md).
 */
export function TripMapScreen({
  trip,
  participants,
  meId,
  token,
  readOnly,
  connection,
  state,
  owner,
  offline = false,
  onUnknownParticipant,
  onSaveTrip,
  leave,
  services: givenServices,
  loadMap: givenLoadMap,
  undo: givenUndo,
  now = Date.now,
  openPinId = null,
  onOpenPinDone,
}: {
  trip: Trip;
  participants: Participant[];
  meId: string;
  token: string;
  readOnly: boolean;
  connection: TripConnection;
  state: ConnectionState;
  /** 만든 사람이면 초대 링크와 여행 관리가 있다(결정 0036). 아니면 null이다 */
  owner: OwnerTools | null;
  /**
   * 서버에 닿지 못해 이 기기의 저장본으로 열었다(결정 0077).
   * 띠로 알리고 검색과 붙여넣기를 감춘다. 고친 것은 여느 때처럼 이 기기에 남는다
   */
  offline?: boolean;
  /**
   * 문서나 접속 상태에서 목록에 없는 참여자를 만났다. 부르는 쪽이 목록을 다시 받는다(결정 0008).
   * 받기가 실패하면 거절되는 약속을 돌려준다
   */
  onUnknownParticipant?: () => Promise<void>;
  /** 여행 정보를 고친다(결정 0033). 실패하면 던진다. 없으면 고치기 단추를 숨긴다 */
  onSaveTrip?: (values: TripFormValues) => Promise<void>;
  /**
   * 여행에서 나가기(결정 0085). 부르는 쪽이 이 기기의 여행을 지우고 화면을 옮긴다.
   * 없으면 `여행에서 나가기`를 그리지 않는다
   */
  leave?: LeaveFlow | undefined;
  /** 바깥에 맡기는 일을 바꿔 끼운다(결정 0068). 처음 것만 쓴다. 없으면 API 서버를 부른다 */
  services?: TripServices;
  /** 테스트는 가짜 지도를 넘긴다. 없으면 국내는 카카오 지도, 해외는 MapLibre 지도다(결정 0087) */
  loadMap?: MapLoader;
  /**
   * 이 문서의 되돌리기. 나라가 바뀌어 화면을 새로 만들어도 되돌리기 단계를 잇도록 TripView가 넘긴다.
   * 없으면 화면이 만든다
   */
  undo?: TripUndo;
  /** 오늘이 며칠째인지 보는 시계. 테스트가 바꿔 끼운다. 렌더마다 같은 함수여야 한다 */
  now?: () => number;
  /**
   * 열어 달라는 장소(주소의 `?pin=`, 결정 0092). 알림을 누르면 온다.
   * 서버와 문서를 맞춘 뒤 그 장소가 있으면 카드를 열고 `onOpenPinDone`을 부른다. 지운 장소면 열지 않는다
   */
  openPinId?: string | null;
  onOpenPinDone?: () => void;
}) {
  const { doc, awareness } = connection;
  const canEdit = !readOnly;
  // 장소 검색과 붙여넣기는 API 서버를 거친다. 저장본으로 열었으면 감춘다(결정 0077).
  const canSearch = canEdit && !offline;

  // 문서 하나에 하나씩. 토큰이 바뀌면 TripPage가 key로 TripView째 새로 만들어 연결도 새것이 된다.
  // 되돌리기는 따로 치우지 않는다. 연결을 닫으면 문서가 없어지고 그때 함께 없어진다.
  const [undo] = useState(() => givenUndo ?? createTripUndo(doc));
  // 해외 여행은 지도, 검색, 핀이 해외 공급자로 바뀐다(결정 0087, 0088).
  // 나라가 바뀌면 TripView가 key로 이 화면을 새로 만든다. 그래서 처음 값만 쓴다.
  const [country] = useState(() => tripCountry(trip));
  const overseas = country !== DOMESTIC;
  const [loadMap] = useState<MapLoader>(
    () => givenLoadMap ?? (overseas ? loadWorldMap : loadKakaoMap),
  );
  const [initialView] = useState(() => overseasView(country) ?? undefined);
  const [services] = useState(
    () => givenServices ?? createApiServices(trip.id, token, country),
  );
  const { search } = services;
  // 가계부의 오늘 기준 환율은 이 화면의 메모리에 한 시간 둔다(결정 0094).
  const [rates] = useState(() => createRateBook(services.exchangeRate));
  // 이 기기에서 켜 둔 댓글 알림을 서버에 다시 적는다(결정 0092). 브라우저가 구독을 바꿨어도 따라간다.
  useEffect(() => {
    const push = services.push;
    if (push === null || offline) {
      return;
    }
    let storage;
    try {
      storage = services.openStorage();
    } catch {
      return;
    }
    void resyncPush({
      tripId: trip.id,
      api: push,
      browser: realPushBrowser(),
      storage,
    });
  }, [services, trip.id, offline]);
  // 여행 지역에서 가까운 장소를 먼저 찾는다(결정 0040). 지역의 좌표는 이 객체의 메모리에만 있다.
  const [area] = useState(() =>
    overseas
      ? createWorldArea(search, trip.region, country)
      : createTripArea(search, trip.region),
  );
  useEffect(() => area.setRegion(trip.region), [area, trip.region]);
  // 해외 지도에는 카카오에서 찾은 위치를 그리지 않는다. 카카오 핀은 '위치를 찾지 못함'에 둔다(결정 0088).
  const [resolver] = useState(() =>
    overseas
      ? createPlaceResolver(NO_KAKAO_SEARCH)
      : createPlaceResolver(search, { centers: area }),
  );
  // 해외 여행의 한국어 검색은 검색을 누를 때만 찾는다. 공급자가 자동 완성을 막는다(결정 0096).
  const [searchBox] = useState(() =>
    createPlaceSearchBox(area, overseas ? { manual: hasHangul } : {}),
  );
  const [lookupStore] = useState(() => createPlaceLookupStore(resolver));
  const [pinsStore] = useState(() => createPinsStore(doc));
  const [remoteStore] = useState(() => createRemotePinStore(awareness));
  const [votesStore] = useState(() => createVotesStore(doc));
  const [voteEndStore] = useState(() => createCandidatesVoteEndStore(doc));
  // 댓글(결정 0059). 읽은 댓글은 이 기기에만, 쓰다 만 글은 이 화면의 메모리에만 둔다.
  const [commentsStore] = useState(() => createCommentsStore(doc));
  const [commentsSeen] = useState(() =>
    createCommentsSeenStore(trip.id, services.openStorage),
  );
  const [commentDrafts] = useState(createCommentDrafts);
  const [packingStore] = useState(() => createPackingStore(doc));
  const [expensesStore] = useState(() => createExpensesStore(doc));
  // 저장한 틀(결정 0101). 여기서는 저장한 사람을 참여자 목록에서 찾는 데만 쓴다.
  const [templatesStore] = useState(() => createSavedTemplatesStore(doc));
  const [budgetStore] = useState(() => createBudgetStore(doc));
  const [paymentsStore] = useState(() => createPaymentsStore(doc));
  // 지운 장소(결정 0078). 누가 지웠든 모아 보고 되살린다.
  const [deletedStore] = useState(() => createDeletedPinsStore(doc));
  // 붙여넣기(F-11). 패널을 닫아도 확인 중인 줄을 지킨다.
  const [pasteReview] = useState(() =>
    createPasteReview({
      preview: services.preview ?? (() => Promise.resolve([])),
      search,
      nearby: area,
      kakaoLinks: () => !overseas,
    }),
  );
  // 사진으로 후보 넣기(결정 0076). 읽은 위치와 찍은 시각은 이 화면의 메모리에만 있다.
  const [photoReview] = useState(() =>
    createPhotoReview({ read: readPhotoFile, anywhere: overseas }),
  );
  // 구간 이동 시간(결정 0050). 받은 값은 이 화면의 메모리에만 있다. 구독은 그리는 쪽이 한다.
  const [travelTimes] = useState(() =>
    createTravelTimeStore(services.travelTime),
  );
  const days = useMemo(
    () => tripDays(trip.startDate, trip.endDate),
    [trip.startDate, trip.endDate],
  );
  // 해외 장소의 영업시간, 전화, 웹사이트(결정 0105). 받은 값은 이 화면의 메모리에만 있다.
  // 저장본으로 열었으면 부르지 않는다. 어차피 서버에 닿지 못한다.
  const [placeDetails] = useState(
    () =>
      services.placeDetails && createPlaceDetailsStore(services.placeDetails),
  );
  const placeHours = useMemo(
    () =>
      placeDetails && !offline ? { store: placeDetails, days, country } : null,
    [placeDetails, offline, days, country],
  );
  const totalDays = dayCount(trip.startDate, trip.endDate);
  // 기간이 바뀌면 기간 밖 Day가 달라지므로 새로 만든다(결정 0021).
  const routeStore = useMemo(
    () => createRouteStore(doc, totalDays),
    [doc, totalDays],
  );

  const pins = useSyncExternalStore(pinsStore.subscribe, pinsStore.getSnapshot);
  const votes = useSyncExternalStore(
    votesStore.subscribe,
    votesStore.getSnapshot,
  );
  const candidatesEnd = useSyncExternalStore(
    voteEndStore.subscribe,
    voteEndStore.getSnapshot,
  );
  const comments = useSyncExternalStore(
    commentsStore.subscribe,
    commentsStore.getSnapshot,
  );
  const savedTemplates = useSyncExternalStore(
    templatesStore.subscribe,
    templatesStore.getSnapshot,
  );
  const seenComments = useSyncExternalStore(
    commentsSeen.subscribe,
    commentsSeen.getSnapshot,
  );
  const commentCounts = useMemo(
    () => countComments(comments, seenComments, meId),
    [comments, seenComments, meId],
  );
  const packing = useSyncExternalStore(
    packingStore.subscribe,
    packingStore.getSnapshot,
  );
  const expenses = useSyncExternalStore(
    expensesStore.subscribe,
    expensesStore.getSnapshot,
  );
  const budget = useSyncExternalStore(
    budgetStore.subscribe,
    budgetStore.getSnapshot,
  );
  const payments = useSyncExternalStore(
    paymentsStore.subscribe,
    paymentsStore.getSnapshot,
  );
  const deletedPins = useSyncExternalStore(
    deletedStore.subscribe,
    deletedStore.getSnapshot,
  );
  const route = useSyncExternalStore(
    routeStore.subscribe,
    routeStore.getSnapshot,
  );
  // 숙소 확정(F-13). 기간이 바뀌면 기간 밖 밤이 달라지므로 새로 만든다(결정 0026).
  const lodgingStore = useMemo(
    () => createLodgingStore(doc, totalDays),
    [doc, totalDays],
  );
  const lodging = useSyncExternalStore(
    lodgingStore.subscribe,
    lodgingStore.getSnapshot,
  );
  // 하루 시간표의 시작 시각(결정 0058)
  const dayStartsStore = useMemo(
    () => createDayStartsStore(doc, totalDays),
    [doc, totalDays],
  );
  const dayStarts = useSyncExternalStore(
    dayStartsStore.subscribe,
    dayStartsStore.getSnapshot,
  );
  // 사람이 적은 구간 이동 시간(결정 0104)
  const legTimesStore = useMemo(() => createLegTimesStore(doc), [doc]);
  const legTimes = useSyncExternalStore(
    legTimesStore.subscribe,
    legTimesStore.getSnapshot,
  );
  const writeLegTime: WriteLegTime | null = canEdit
    ? (leg, value) => setLegTime(doc, leg.fromId, leg.toId, value, undo.origin)
    : null;
  const stayStates = useMemo(
    () => lodgingStates(pins, lodging),
    [pins, lodging],
  );
  const places = useSyncExternalStore(
    lookupStore.subscribe,
    lookupStore.getSnapshot,
  );
  const remote = useSyncExternalStore(
    remoteStore.subscribe,
    remoteStore.getSnapshot,
  );
  const [searchStore] = useState<Store<PlaceSearchState>>(() => ({
    subscribe: (listener) => searchBox.subscribe(listener),
    getSnapshot: () => searchBox.getState(),
  }));
  const searchState = useSyncExternalStore(
    searchStore.subscribe,
    searchStore.getSnapshot,
  );
  // 화면을 떠나면 기다리는 검색과 받는 중인 응답을 버린다. dispose()는 쓰지 않는다.
  // StrictMode가 이펙트를 두 번 돌리면 dispose한 상자를 다시 쓰게 되기 때문이다.
  useEffect(() => () => searchBox.setInput(""), [searchBox]);
  const pasteState = useSyncExternalStore(
    pasteReview.subscribe,
    pasteReview.getState,
  );
  const [pasteSummary, setPasteSummary] = useState<string | null>(null);
  const photoState = useSyncExternalStore(
    photoReview.subscribe,
    photoReview.getState,
  );
  const [photoSummary, setPhotoSummary] = useState<string | null>(null);
  const [subscribeUndo] = useState(
    () => (listener: () => void) => undo.onChange(listener),
  );
  const canUndo = useSyncExternalStore(subscribeUndo, () => undo.canUndo());
  const canRedo = useSyncExternalStore(subscribeUndo, () => undo.canRedo());

  const [map, setMap] = useState<MapView | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  /** 붙여넣기 패널이 열려 있는지. 사진을 다 읽은 뒤에 본다 */
  const pasteOpen = useRef(false);
  useEffect(() => {
    pasteOpen.current = panel?.type === "paste";
  });
  /** 휴대폰에서 붙여넣기의 `지도`를 누른 단추. 패널로 돌아오면 초점을 돌려준다 */
  const peekOpener = useRef<HTMLElement | null>(null);
  /** 휴대폰에서 붙여넣기의 자리를 보는 동안 남는 `붙여넣기로 돌아가기` */
  const peekBack = useRef<HTMLButtonElement>(null);
  // '정할 것'에서 펼친 자리. 후보 카드를 보고 돌아와도 그대로 펼쳐져 있게 패널 밖에 둔다.
  const [openSlotId, setOpenSlotId] = useState<string | null>(null);
  const [panelFocus] = useState(() =>
    createPanelFocus(() => document.querySelector<HTMLElement>(".trip-card")),
  );
  // 초대·설정 다이얼로그의 "접속 중"
  const onlineIds = useOnlineIds(awareness);
  // 오늘 모드(결정 0049). 여행 기간 안이면 오늘 Day로 시작한다. 휴대폰 시트는 오늘만 보여 줄 수 있다.
  // 오늘은 여행지 시간대의 날짜다(결정 0095). 나라가 같아도 고른 시간대가 바뀌면 다시 센다.
  const mobile = useIsMobile();
  const timeZone = tripTimeZone(trip);
  // 투표 마감(결정 0097). 마감 시각은 여행지 시간대로 적는다. 지도 화면은 마감이 지날 때만 다시 그린다.
  const voteTimes = useMemo(
    () => voteEndTimes(pins, candidatesEnd),
    [pins, candidatesEnd],
  );
  const voteCut = useVoteCut(now, voteTimes);
  const placeEnds = useMemo(
    () => placeVoteEnds(pins, candidatesEnd),
    [pins, candidatesEnd],
  );
  /** 이 장소의 표를 더 넣거나 뺄 수 없는지. 막는 것은 화면이다 */
  const voteEnded = (pinId: string) => isVoteEnded(placeEnds, pinId, voteCut);
  const candidatesEnded =
    candidatesEnd !== null && isPast(candidatesEnd.endsAt, voteCut);
  /** 정하지 않은 자리의 투표가 마감됐는지 */
  const slotEnded = (slot: Pin) =>
    slot.slot?.choice === null &&
    slot.slot.ends !== undefined &&
    isPast(slot.slot.ends.endsAt, voteCut);
  const todayNumber = todayDayNumber(
    trip.startDate,
    trip.endDate,
    useToday(now, timeZone),
  );
  const [sheetMode, setSheetMode] = useState<SheetMode>("today");
  const showToday = mobile && sheetMode === "today" && todayNumber !== null;
  const [visitedStore] = useState(() =>
    createVisitedStore(trip.id, services.openStorage),
  );
  const visited = useSyncExternalStore(
    visitedStore.subscribe,
    visitedStore.getSnapshot,
  );
  // 고른 탭. Day 번호거나 전체(ALL_TAB), 후보(CANDIDATES_TAB)다. Day를 고르면 지도에 그 Day만 그린다(결정 0071).
  // 아직 고르지 않았으면(null) 오늘 Day다. 여행 기간 밖이면 넓은 화면은 전체, 휴대폰은 Day 1이다(결정 0070).
  const [chosenTab, setTab] = useState<number | null>(null);
  const pickedTab =
    (showToday ? null : chosenTab) ??
    todayNumber ??
    (mobile || days.length === 1 ? 1 : ALL_TAB);
  // 기간을 줄여 고른 Day가 없어지면 마지막 Day를 보여 준다.
  const tab = shownTab(days, pickedTab);
  // `장소 넣기`를 누른 Day. 찾은 장소를 그 Day에 바로 넣는다. 검색을 비우면 잊는다.
  const [addDay, setAddDay] = useState<number | null>(null);
  // 숙소 비교를 여는 동안 지도에 숙소 핀만 그린다. 패널에서 끌 수 있다.
  const [onlyLodging, setOnlyLodging] = useState(true);
  // 숙소 반경 원과 고른 숙소. 화면 상태라 문서와 접속 상태에 쓰지 않는다(결정 0080).
  const [lodgingRadius, setLodgingRadius] = useState<LodgingRadius>(
    DEFAULT_LODGING_RADIUS,
  );
  const [radiusFocus, setRadiusFocus] = useState<string | null>(null);
  const focusDay = days.some((d) => d.number === tab) ? tab : null;
  const [searchText, setSearchText] = useState("");
  const [guideClosed, setGuideClosed] = useState(false);
  // 서버와 한 번이라도 맞췄는지. 빈 여행 안내는 그 뒤에만 믿는다. 렌더 중에 한 번만 켠다.
  const [everSynced, setEverSynced] = useState(state.status === "synced");
  if (state.status === "synced" && !everSynced) {
    setEverSynced(true);
  }
  // 휴대폰 화면(F-10). 시트 크기와 검색 화면은 화면 상태다(결정 0035).
  // 오늘 모드로 열면 다음 장소 카드가 다 보이게 펼쳐 둔다.
  const [sheet, setSheet] = useState<SheetSize>(
    showToday ? "expanded" : "collapsed",
  );
  /** 지도 위 상태 띠의 아래 끝(px). 띠가 없으면 0이다 */
  const [statusBottom, setStatusBottom] = useState(0);
  const sheetDrag = useSheetDrag(sheet, setSheet, statusBottom);
  // 저장본으로 열고 지도를 띄우지 못하면 지도 대신 일정 목록을 보여 준다. 휴대폰은 시트를 펼친다.
  const [mapFailed, setMapFailed] = useState(false);
  const showListInstead = useCallback(() => {
    setMapFailed(true);
    setSheet("expanded");
  }, []);
  const noMap = offline && mapFailed;
  const [searchOpen, setSearchOpen] = useState(false);
  // 알림을 눌러 온 장소(`?pin=`, 결정 0092). 서버와 한 번 맞춘 뒤 카드를 연다. 렌더 중에 한 번만 한다.
  // 장소가 없으면 지금 서버와 맞춘 상태일 때만 지운 장소로 본다. 끊긴 동안이면 다시 맞출 때까지 기다린다.
  // 지도 옮기기와 주소 지우기는 아래 이펙트가 한다.
  const [linkedPin, setLinkedPin] = useState<string | null>(null);
  if (!openPinId && linkedPin !== null) {
    setLinkedPin(null);
  }
  if (openPinId && everSynced && linkedPin !== openPinId) {
    const linkedExists = pins.some((p) => p.id === openPinId);
    if (linkedExists || state.status === "synced") {
      setLinkedPin(openPinId);
    }
    if (linkedExists) {
      setSearchOpen(false);
      setPanel({ type: "pin", id: openPinId });
    }
  }
  // 보드 보기(F-07). 데스크톱에만 있다. 지도는 그대로 두고 위를 덮는다(결정 0038).
  const [view, setView] = useState<"map" | "board">("map");
  const board = view === "board" && !mobile;
  // 휴대폰에서 지금 떠 있는 것. 지도를 옮기거나 남의 커서를 붙일 때 덮인 자리를 비운다.
  const pastePlacing =
    panel?.type === "paste" && pasteState.placingKey !== null;
  const pastePeek = mobile && panel?.type === "paste" && panel.peek === true;
  const layer = mobileLayer({
    panel: panel?.type ?? null,
    searchOpen,
    pastePlacing,
    pastePeek,
  });
  // 자리를 보러 가면 남는 단추로, 돌아오면 누른 `지도`로 초점을 옮긴다. 가려진 단추에는 초점이 남지 못한다.
  useEffect(() => {
    if (pastePeek) {
      peekBack.current?.focus({ preventScroll: true });
      return;
    }
    const opener = peekOpener.current;
    peekOpener.current = null;
    // 그사이 다른 패널로 넘어갔으면 그 패널이 초점을 가졌다.
    if (opener?.isConnected && document.activeElement === document.body) {
      opener.focus({ preventScroll: true });
    }
  }, [pastePeek]);
  const cursorInsets = useCallback(
    (size: { height: number }) =>
      mobileEdgeInsets(layer, sheet, size.height, statusBottom),
    [layer, sheet, statusBottom],
  );
  const followPadding = useCallback(
    (height: number) => mobilePinPadding(layer, sheet, height, statusBottom),
    [layer, sheet, statusBottom],
  );
  const dragPresence = useMapPresence(map, awareness);
  // 따라가기(결정 0048). 앱이 지도를 옮길 때는 map을 바로 부르지 않고 follow.move를 쓴다.
  const follow = useFollow({
    map,
    awareness,
    pins,
    places,
    fitPadding: FIT_PADDING,
    pinPadding: mobile ? followPadding : null,
    mapHidden: board,
    onAppMove: dragPresence.rest,
    onStart: () => {
      setView("map");
      setSheet("collapsed");
      setPanel((current) => (current?.type === "people" ? null : current));
      return mobile
        ? (height) =>
            mobilePinPadding("sheet", "collapsed", height, statusBottom)
        : null;
    },
  });
  const { move: moveMap, afterRelease } = follow;
  const chat = useCursorChat({
    presence: dragPresence,
    online: state.status === "synced" || state.status === "connected",
    mobile,
    mapHidden: board,
  });
  const onChatKey = chat.onKey;

  const ctx: PinWriteContext = useMemo(
    () => ({ participantId: meId, origin: undo.origin }),
    [meId, undo],
  );
  const me = participants.find((p) => p.id === meId) ?? null;
  // 만든 사람은 나가지 않고 여행을 지운다. 저장본으로 열었으면 서버에 닿지 않아 감춘다.
  const leaveService = services.leaveTrip;
  const leaveTool = useMemo<LeaveTool | undefined>(
    () =>
      leaveService && leave && me !== null && !me.owner && !offline
        ? {
            run: () => leave.run(leaveService),
            hasUnsent: leave.hasUnsent,
            subscribeUnsent: leave.subscribeUnsent,
          }
        : undefined,
    [leaveService, leave, me, offline],
  );

  // 목록에 없는 참여자를 처음 만날 때만 다시 받게 한다. 다시 받아도 없는 id로 계속 부르지 않는다.
  // 받기가 실패하면 그 id를 빼서 다음 변경 때 다시 묻는다.
  const askedIds = useRef(new Set<string>());
  const reportUnknown = useEffectEvent((ids: readonly string[]) => {
    Promise.resolve(onUnknownParticipant?.()).catch(() => {
      for (const id of ids) {
        askedIds.current.delete(id);
      }
    });
  });
  useEffect(() => {
    const known = new Set(participants.map((p) => p.id));
    const fresh = [
      ...pins.map((pin) => pin.createdBy),
      ...pins.map((pin) => pin.confirmed?.by ?? null),
      ...pins.map((pin) => pin.slot?.choice?.by ?? null),
      ...[...lodging.nights.values()].map((stay) => stay.by),
      ...[...votes.values()].flatMap((voters) =>
        voters.map((v) => v.participantId),
      ),
      ...[...comments.values()].flatMap((list) => list.map((c) => c.by)),
      ...deletedPins.map((pin) => pin.by),
      ...packingPeople(packing),
      ...ledgerPeople(expenses, payments),
      ...savedTemplates.map((template) => template.by),
      ...remote.participantIds,
    ].filter(
      (id): id is string =>
        id !== null && !known.has(id) && !askedIds.current.has(id),
    );
    if (fresh.length > 0) {
      for (const id of fresh) {
        askedIds.current.add(id);
      }
      reportUnknown(fresh);
    }
  }, [
    pins,
    votes,
    comments,
    deletedPins,
    lodging,
    packing,
    expenses,
    payments,
    savedTemplates,
    remote.participantIds,
    participants,
  ]);
  const selectedPin =
    panel?.type === "pin" || panel?.type === "page"
      ? (pins.find((p) => p.id === panel.id) ?? null)
      : null;
  const pinComments =
    (selectedPin && comments.get(selectedPin.id)) ?? NO_PIN_COMMENTS;
  // 열어 둔 핀이 사라지면(남이 지움) 카드나 페이지를 닫는다. 남이 되돌려 핀이 돌아와도 다시 열지 않는다.
  // 페이지 문서는 지우지 않는다. 되돌려 핀이 돌아오면 페이지도 그대로 열린다(결정 0029).
  // 선택은 사람이 고를 때만 보낸다(결정 0016).
  if (
    (panel?.type === "pin" || panel?.type === "page") &&
    selectedPin === null
  ) {
    setPanel(null);
  }

  // 다른 사람이 새로 넣은 카카오 핀도 이 화면이 직접 찾는다(결정 0007).
  useEffect(() => {
    lookupStore.ensure(
      pins.flatMap((pin) => (pin.kind === "kakao" ? [pin.kakao] : [])),
    );
  }, [pins, lookupStore]);
  // 저장본으로 연 동안 찾지 못한 카카오 핀은 인터넷이 돌아오면 다시 찾는다(결정 0077).
  // 그동안 이름은 사람이 쓴 이름이나 검색어다(pinLabel).
  const openedOffline = useRef(offline);
  useEffect(() => {
    if (openedOffline.current && !offline) {
      for (const pin of pins) {
        if (pin.kind === "kakao" && pinLocated(pin, places) === "error") {
          lookupStore.retry(pin.kakao);
        }
      }
    }
    openedOffline.current = offline;
  }, [offline, pins, places, lookupStore]);

  // 접속 상태: 나는 누구인지, 무엇을 골랐는지.
  useEffect(() => {
    if (awareness && me) {
      setPresenceField(awareness, "participant", {
        id: me.id,
        nickname: me.nickname,
        color: me.color,
      });
    }
  }, [awareness, me]);
  const selectedId = selectedPin?.id ?? null;
  useEffect(() => {
    if (awareness) {
      setPresenceField(awareness, "selection", selectedId);
    }
  }, [awareness, selectedId]);

  // 처음 한 번 핀이 다 보이게 지도를 맞춘다. 핀이 없으면 여행 지역으로 옮긴다.
  // 찾을 카카오 핀이 많으면 아는 자리로 먼저 맞추고, 다 찾은 뒤 다시 맞춘다(결정 0046).
  const fitted = useRef(false);
  /** 먼저 맞춘 지도 영역. 그사이 사람이 지도를 움직였는지 본다 */
  const earlyView = useRef<MapViewState | null>(null);
  // 핀을 끌거나 길게 누르는 중에 지도를 맞추면 누른 곳과 다른 자리가 문서에 써진다.
  // 핀이 이벤트를 멈추므로 캡처 단계에서 받는다.
  const press = useRef({ down: false, sinceEarly: false });
  useEffect(() => {
    if (!map) {
      return;
    }
    const onDown = () => {
      press.current = { down: true, sinceEarly: true };
    };
    const onUp = () => {
      press.current.down = false;
    };
    map.container.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return () => {
      map.container.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
    };
  }, [map]);
  const docReady =
    state.status === "synced" ||
    (state.localLoaded &&
      state.status !== "connecting" &&
      state.status !== "connected");
  /** 탭에 맞춰 지도에 담을 자리들. 고른 Day에 아는 자리가 없으면 모든 핀이다(`part`가 거짓) */
  const tabPositions = useCallback(
    (day: number | null) => {
      const own =
        day === null ? [] : dayPositions(route, lodging, day, pins, places);
      return own.length > 0
        ? { positions: own, part: true }
        : { positions: drawablePositions(pins, places), part: false };
    },
    [route, lodging, pins, places],
  );
  const settled = docReady && placesSettled(pins, places);
  const fitsEarly = docReady && !settled && canFitEarly(pins, places);
  useEffect(() => {
    // 누르는 중이면 건너뛴다. 다음 장소를 찾았을 때 다시 본다.
    if (map && fitsEarly && !earlyView.current && !press.current.down) {
      const { positions, part } = tabPositions(focusDay);
      (part ? moveMap.fitFirstDay : moveMap.fitFirst)(
        positions,
        mobile ? sheetFitPadding(sheet, window.innerHeight) : undefined,
      );
      earlyView.current = map.getView();
      press.current.sinceEarly = false;
    }
  }, [map, moveMap, fitsEarly, tabPositions, focusDay, mobile, sheet]);
  useEffect(() => {
    if (!map || fitted.current || !settled) {
      return;
    }
    fitted.current = true;
    if (
      earlyView.current &&
      (press.current.sinceEarly || !sameView(earlyView.current, map.getView()))
    ) {
      return;
    }
    const { positions, part } = tabPositions(focusDay);
    if (positions.length > 0) {
      (part ? moveMap.fitFirstDay : moveMap.fitFirst)(
        positions,
        mobile ? sheetFitPadding(sheet, window.innerHeight) : undefined,
      );
      return;
    }
    // 찾은 위치는 지도를 옮기는 데만 쓰고 어디에도 두지 않는다.
    // 해외는 여행 나라 안의 결과만 본다. 못 찾으면 처음 보여 준 나라 그대로 둔다.
    const regionCenter = overseas
      ? area.centerOf(trip.region)
      : search.searchPlaces(trip.region, 1).then(({ places: found }) => {
          const first = found[0];
          return first ? { lat: first.lat, lng: first.lng } : null;
        });
    regionCenter.then(
      (center) => {
        if (center) {
          moveMap.showRegion(center, REGION_LEVEL);
        }
      },
      () => undefined,
    );
  }, [
    map,
    moveMap,
    settled,
    tabPositions,
    focusDay,
    search,
    area,
    overseas,
    trip.region,
    mobile,
    sheet,
  ]);

  // 검색 결과를 띄운 채 찍거나 옮긴 좌표는 저장할 수 없다(결정 0007). 찍거나 끌기 전에 미리보기를 지운다.
  const clearSearch = useCallback(() => {
    setAddDay(null);
    setSearchText("");
    searchBox.setInput("");
  }, [searchBox]);

  // 되돌리기가 효과 없이 끝나면(남이 이미 바꾼 단계) 잠깐 알린다(결정 0017).
  const [undoNote, setUndoNote] = useState<string | null>(null);
  const runUndo = useCallback(
    (action: UndoAction) => {
      const ready = action === "undo" ? undo.canUndo() : undo.canRedo();
      const changed = action === "undo" ? undo.undo() : undo.redo();
      if (ready && !changed) {
        setUndoNote("다른 사람이 이미 바꾼 내용이라 그대로 뒀어요.");
      }
    },
    [undo],
  );
  useEffect(() => {
    if (undoNote === null) {
      return;
    }
    const timer = setTimeout(() => setUndoNote(null), UNDO_NOTE_MS);
    return () => clearTimeout(timer);
  }, [undoNote]);

  // Esc는 카드를 닫는다. 되돌리기 단축키는 편집 권한일 때 입력칸 밖에서만 받는다.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!isTextTarget(event.target)) {
          setPanel(null);
        }
        return;
      }
      if (onChatKey(event)) {
        return;
      }
      const action = canEdit && !isDialogOpen() ? undoKeyAction(event) : null;
      if (action) {
        event.preventDefault();
        runUndo(action);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit, runUndo, onChatKey]);

  // 붙여넣기에서 고른 장소와 사진으로 찾은 자리도 점선 미리보기로 그린다.
  // 자리를 찍는 동안에는 그리지 않는다(결정 0007).
  const previews = useMemo(() => {
    if (pastePlacing) {
      return [];
    }
    const byPlace = new Map<
      string,
      Pick<Place, "placeId" | "name" | "lat" | "lng">
    >(searchState.places.map((p) => [p.placeId, p]));
    if (panel?.type === "paste") {
      for (const row of pasteState.rows) {
        if (
          row.chosen &&
          row.result === null &&
          !byPlace.has(row.chosen.placeId)
        ) {
          byPlace.set(row.chosen.placeId, row.chosen);
        }
      }
    }
    if (panel?.type === "paste" && photoState.phase === "review") {
      for (const row of photoState.rows) {
        if (row.result === null) {
          byPlace.set(`photo:${row.key}`, {
            placeId: `photo:${row.key}`,
            name: row.name,
            ...row.position,
          });
        }
      }
    }
    return [...byPlace.values()];
  }, [
    pastePlacing,
    searchState.places,
    panel?.type,
    pasteState.rows,
    photoState,
  ]);

  /** 지금 내가 지도에서 끄는 핀 */
  const [dragId, setDragId] = useState<string | null>(null);
  const lodgingOpen = panel?.type === "lodging";
  const center = useMemo(() => routeCenter(pins, places), [pins, places]);
  // Day를 골랐어도 지금 보고 있는 것은 지도에 남긴다. 연 카드의 핀, 끄는 핀, 펼친 자리의 후보, 숙소 비교의 숙소,
  // 따라가는 사람이 연 핀이다(결정 0071).
  const openId =
    panel?.type === "pin" || panel?.type === "page" ? panel.id : null;
  const shownSlotId = panel?.type === "decisions" ? openSlotId : openId;
  const leaderId = follow.state.leader?.id;
  const keep = useMemo(
    () =>
      watchedPins({
        pins,
        openId,
        dragId,
        slotId: shownSlotId,
        lodging: lodgingOpen,
        leaderPins:
          leaderId === undefined ? [] : (remote.openPins.get(leaderId) ?? []),
      }),
    [pins, openId, dragId, shownSlotId, lodgingOpen, remote.openPins, leaderId],
  );
  const views = useMemo(
    () =>
      buildPinViews({
        pins,
        places,
        drags: remote.drags,
        selections: remote.selections,
        previews,
        canEdit,
        votes,
        route,
        focusDay,
        keep,
        openId,
        lodging,
        lodgingStates: stayStates,
        // 숙소 후보가 없으면 거르지 않는다. 지도가 텅 비고, 끄는 단추도 없다.
        onlyLodging:
          lodgingOpen &&
          onlyLodging &&
          pins.some((pin) => pin.category === "lodging"),
        center: lodgingOpen ? center : null,
      }),
    [
      pins,
      places,
      remote,
      previews,
      canEdit,
      votes,
      route,
      focusDay,
      keep,
      openId,
      lodging,
      stayStates,
      lodgingOpen,
      onlyLodging,
      center,
    ],
  );
  // 펼쳐 본 동선 정리 제안(결정 0066). 화면 상태로만 둔다.
  const [tidyPath, setTidyPath] = useState<LatLng[] | null>(null);
  const lines = useMemo(
    () => [
      ...(tidyPath && focusDay !== null ? [tidyLine(focusDay, tidyPath)] : []),
      ...buildRouteLines({
        route,
        lodging,
        pins,
        places,
        drags: remote.drags,
        focusDay,
      }),
    ],
    [route, lodging, pins, places, remote.drags, focusDay, tidyPath],
  );
  const candidateRows = useMemo(
    () => buildCandidateRows(pins, places, votes, stayStates, commentCounts),
    [pins, places, votes, stayStates, commentCounts],
  );
  const lodgingRows = useMemo(
    () =>
      buildLodgingRows({
        pins,
        places,
        votes,
        states: stayStates,
        center,
        comments: commentCounts,
        radius: radiusMeters(lodgingRadius.minutes),
      }),
    [
      pins,
      places,
      votes,
      stayStates,
      center,
      commentCounts,
      lodgingRadius.minutes,
    ],
  );
  // 숙소 비교를 연 동안만 그린다. 카카오에서 받은 위치는 그리는 데만 쓴다(결정 0007).
  const circles = useMemo(
    () =>
      lodgingOpen
        ? lodgingCircles(lodgingRows, lodgingRadius, radiusFocus)
        : NO_CIRCLES,
    [lodgingOpen, lodgingRows, lodgingRadius, radiusFocus],
  );
  // 숙소 핀의 상태는 숙소 줄만 쓴다. 동선 줄에는 숙소가 없어 넘겨도 같다.
  const rowsFor = useCallback(
    (ids: readonly string[]) =>
      buildRowsFor(ids, pins, places, votes, stayStates, commentCounts),
    [pins, places, votes, stayStates, commentCounts],
  );
  const unscheduledRows = useMemo(
    () => rowsFor(route.unscheduled),
    [route, rowsFor],
  );
  const dayRows = (day: number) => rowsFor(route.days.get(day) ?? []);
  const lodgingRow = (pinId: string | null) =>
    pinId === null ? null : (rowsFor([pinId])[0] ?? null);
  const pinIds = useMemo(() => new Set(pins.map((pin) => pin.id)), [pins]);

  // 동선 끌기(F-07). 끄는 동안은 화면 상태로만 두고, 손을 뗄 때 한 번만 문서에 쓴다.
  // 놓을 때의 문서를 기준으로 쓴다. 끄는 사이 남이 Day를 바꿨어도 놓은 자리를 따른다.
  // 같은 Day 탭에 놓았는지는 setPinDay가 지금 문서를 보고 판단한다.
  const dropStop = (pinId: string, target: RouteDropTarget) => {
    if (!canEdit) {
      return;
    }
    if (target.kind === "list") {
      const { before, after } = neighborsAt(
        route.days.get(target.day) ?? [],
        pinId,
        target.index,
      );
      moveStop(doc, pinId, target.day, before, after, undo.origin);
    } else {
      setPinDay(
        doc,
        pinId,
        target.kind === "day" ? target.day : null,
        undo.origin,
      );
    }
  };
  const { drag: routeDrag, grip } = useRouteDrag(dropStop);
  // 일정이 길면 화면 밖의 Day에도 놓을 수 있게 카드를 민다.
  const cardRef = useRef<HTMLElement>(null);
  useEdgeScroll(cardRef, routeDrag);

  // 목록 줄과 지도 핀을 잇는다(결정 0073). 이 화면은 구독하지 않는다. 핀 층과 줄만 구독한다.
  const [pinLink] = useState(createPinLink);
  // 지도에서 누른 핀의 줄이 목록에서 보이지 않으면 민다. 휴대폰은 카드가 시트를 덮으니 카드를 닫고 시트가 보일 때 민다.
  const revealing = useRef<string | null>(null);
  const listShown = !mobile || layer === "sheet";
  useEffect(() => {
    const id = revealing.current;
    const card = cardRef.current;
    if (id === null || card === null || !listShown) {
      return;
    }
    revealing.current = null;
    revealLinkedRow(card, id);
  }, [panel, listShown]);
  const stepStop = (day: number, pinId: string, delta: -1 | 1) => {
    const step = stepNeighbors(route.days.get(day) ?? [], pinId, delta);
    if (!canEdit || step === null) {
      return null;
    }
    moveStop(doc, pinId, day, step.before, step.after, undo.origin);
    return step.index;
  };
  const pinnedByPlace = useMemo(() => {
    const byPlace = new Map<string, string>();
    for (const pin of pins) {
      // 자리가 아니라 장소의 카드를 연다. 해외 장소로 넣은 핀은 OpenStreetMap 장소 id로 견준다.
      const key = pin.slot ? null : pinPlaceKey(pin);
      if (key !== null && !byPlace.has(key)) {
        byPlace.set(key, pin.id);
      }
    }
    return byPlace;
  }, [pins]);

  const dragHandlers = useMemo(() => {
    const handlers = pinDragHandlers(
      dragPresence,
      (pinId, latlng) =>
        isLatLng(latlng) && movePin(doc, pinId, latlng, undo.origin),
    );
    // 끄는 도중 보기 권한이 되면 핀 층이 끌기를 취소한다. 그때도 drag를 비워 남의 화면에 흐린 핀이 남지 않게 한다.
    const onDragCancel = (pinId: string) => {
      setDragId(null);
      handlers.onDragCancel(pinId);
    };
    return canEdit
      ? {
          ...handlers,
          onDragStart: (pinId: string) => {
            setDragId(pinId);
            clearSearch();
          },
          onDragEnd: (pinId: string, latlng: LatLng) => {
            setDragId(null);
            return handlers.onDragEnd(pinId, latlng);
          },
          onDragCancel,
        }
      : { onDragCancel };
  }, [dragPresence, doc, undo, canEdit, clearSearch]);

  // 렌더마다 같은 함수여야 한다. 핀 카드가 이 함수가 바뀔 때 주소를 다시 찾는다.
  const findAddress = useCallback(
    (latlng: LatLng) => search.addressAt(latlng),
    [search],
  );

  const changeSearch = (text: string) => {
    setSearchText(text);
    searchBox.setInput(text);
  };

  /**
   * 휴대폰의 검색 화면을 아무것도 고르지 않고 닫는다. 지도의 미리보기도 지운다.
   * 미리보기는 누를 수 없고, 지도에는 치우는 단추가 없다. 결과를 골라 닫을 때는 그 자리를 보여 주려고 남긴다
   */
  const closeSearch = () => {
    setSearchOpen(false);
    clearSearch();
  };

  /** 휴대폰에서 지도를 옮긴 뒤 떠 있을 것이 덮는 자리. 넓은 화면은 가운데로 옮긴다 */
  const coverOf = (view: MapView, next: "card" | "sheet" | "peek") =>
    mobile
      ? mobilePinPadding(next, sheet, view.container.clientHeight, statusBottom)
      : undefined;

  /** 사진으로 찾은 자리로 지도를 옮긴다. 핀이 아니라 미리보기다 */
  const focusSpot = (position: LatLng, next: "sheet" | "peek" = "sheet") => {
    setSearchOpen(false);
    setView("map");
    if (map) {
      const level = Math.min(map.getView().level, FOCUS_LEVEL);
      moveMap.toPlace(position, level, coverOf(map, next));
    }
  };

  /**
   * 붙여넣기 줄과 사진으로 찾은 줄의 `지도`. 그 자리로 지도를 옮긴다.
   * 휴대폰은 패널이 화면 가득이라 패널을 가리고 지도를 보여 준다. 언마운트하지 않아 확인 중인 줄이 남는다.
   */
  const viewPasteSpot = (position: LatLng) => {
    if (!mobile || panel?.type !== "paste") {
      focusSpot(position);
      return;
    }
    const active = document.activeElement;
    peekOpener.current = active instanceof HTMLElement ? active : null;
    setPanel({ ...panel, peek: true });
    focusSpot(position, "peek");
  };

  /** 지도로 본 자리에서 붙여넣기 패널로 돌아간다. 보던 줄이 그대로 다시 보인다 */
  const leavePastePeek = () => {
    setPanel((current) =>
      current?.type === "paste"
        ? {
            type: "paste",
            ...(current.category ? { category: current.category } : {}),
          }
        : current,
    );
  };

  /** 장소로 지도를 옮긴다. 그 장소의 핀이 있으면 pinId를 넘긴다 */
  const focusPlace = (place: Place, pinId?: string) => {
    // 휴대폰은 검색이 지도를 가린다. 고른 장소를 지도에서 보게 검색을 닫는다. 미리보기는 남긴다.
    setSearchOpen(false);
    if (mobile) {
      setAddDay(null);
    }
    setView("map");
    if (map) {
      const position = { lat: place.lat, lng: place.lng };
      const level = Math.min(map.getView().level, FOCUS_LEVEL);
      if (pinId === undefined) {
        moveMap.toPlace(position, level, coverOf(map, "sheet"));
      } else {
        moveMap.toPin(pinId, position, level, coverOf(map, "card"));
      }
    }
  };

  /** `day`가 있으면 후보를 거치지 않고 그 Day 동선에 바로 넣는다 */
  const addPlace = (place: Place, day: number | null = null) => {
    // 카카오 핀의 검색어는 입력칸 글이 아니라 이 결과를 찾은 검색어다. 다시 찾을 때 같은 결과가 나와야 한다.
    // 해외 장소는 위치와 이름을 담은 직접 핀이다(결정 0088).
    const input = placePinInput(place, searchState.pinQuery);
    if (input === null) {
      return;
    }
    if (input.kakao) {
      resolver.remember(place);
    }
    const id =
      day === null
        ? createPin(doc, input, ctx)
        : addPlaceToDay(doc, input, day, ctx);
    setPanel({ type: "pin", id });
    focusPlace(place, id);
  };

  // 체크한 줄을 한 트랜잭션에서 넣는다. 같은 장소의 핀이 있으면 "이미 있음"이다(결정 0024).
  const addPasted = () => {
    const rows = pasteState.rows.filter(
      (row) => row.include && isRowReady(row),
    );
    const inputs = rows.flatMap((row) => {
      const input = rowToPin(row);
      return input ? [{ row, input }] : [];
    });
    if (inputs.length === 0) {
      return;
    }
    const results = addCandidates(
      doc,
      inputs.map((i) => i.input),
      ctx,
    );
    for (const { row } of inputs) {
      if (row.chosen) {
        resolver.remember(row.chosen);
      }
    }
    pasteReview.markAdded(
      inputs.map((i) => i.row.key),
      results,
    );
    const created = results.filter((r) => r.status === "created").length;
    const existed = results.length - created;
    setPasteSummary(
      existed > 0
        ? `${created}곳을 넣었어요. ${existed}곳은 이미 있어요.`
        : `${created}곳을 넣었어요.`,
    );
  };

  // 사진으로 찾은 자리 가운데 체크한 것을 한 트랜잭션에서 직접 핀으로 넣는다(결정 0076).
  const addPhotos = () => {
    const rows = photoState.rows.filter(isPhotoRowReady);
    if (rows.length === 0) {
      return;
    }
    const results = addCandidates(doc, rows.map(photoRowToPin), ctx);
    photoReview.markAdded(
      rows.map((row) => row.key),
      results,
    );
    setPhotoSummary(`${results.length}곳을 넣었어요.`);
  };

  /**
   * 사진을 읽고, 찾은 첫 자리로 지도를 옮긴다.
   * 읽는 사이 다시 골랐거나 패널을 닫았으면 옮기지 않는다. 다른 화면을 보는 중일 수 있다
   */
  const pickPhotos = (files: File[], category?: Category) => {
    setPhotoSummary(null);
    void photoReview.pick(files, category).then((current) => {
      const [first] = photoReview.getState().rows;
      if (current && first && pasteOpen.current) {
        focusSpot(first.position);
      }
    });
  };

  const retryRow = (row: PinRow) => {
    const pin = pins.find((p) => p.id === row.id);
    if (pin?.kind === "kakao") {
      lookupStore.retry(pin.kakao);
    }
  };

  const voteRow = (pinId: string, on: boolean) => {
    // 마감된 투표는 단추가 눌리지 않는다. 단축키와 늦게 그려진 단추도 여기서 막는다(결정 0097).
    if (voteEnded(pinId)) {
      return;
    }
    if (on) {
      vote(doc, pinId, meId, undo.origin);
    } else {
      unvote(doc, pinId, meId, undo.origin);
    }
  };

  const toggleLodging = () => {
    setOnlyLodging(true);
    setRadiusFocus(null);
    setPanel((current) =>
      current?.type === "lodging" ? null : { type: "lodging" },
    );
  };

  const packingActions: PackingActions = useMemo(
    () => ({
      add: (text, each, group, count) =>
        addPackingItem(doc, { text, each, group, count }, ctx),
      addMany: (lines, each, group) =>
        addPackingItems(
          doc,
          lines.map((line) => ({ ...line, each, group })),
          ctx,
        ).length,
      edit: (id, changes) => editPackingItem(doc, id, changes, ctx.origin),
      move: (id, group, before, after) =>
        movePackingItem(doc, id, { group, before, after }, ctx.origin),
      assign: (id, assignee) =>
        setPackingAssignee(
          doc,
          id,
          assignee === "" ? null : assignee,
          ctx.origin,
        ),
      check: (id, on) => setPacked(doc, id, on, ctx),
      remove: (id) =>
        deletePackingItem(doc, id, ctx.origin) ? undo.lastStep() : null,
      undoRemove: (step) => {
        if (undo.lastStep() === step) {
          runUndo("undo");
        }
      },
      onLocalChange: (listener) => observeLocalChanges(doc, listener),
    }),
    [doc, ctx, undo, runUndo],
  );
  const packingButton = (
    <button
      type="button"
      className="btn"
      aria-expanded={panel?.type === "packing"}
      onClick={() =>
        setPanel((current) =>
          current?.type === "packing" ? null : { type: "packing" },
        )
      }
    >
      준비물
    </button>
  );

  const ledgerActions: LedgerActions = useMemo(
    () => ({
      add: (fields) => addExpense(doc, fields, ctx) !== null,
      update: (id, changes) => updateExpense(doc, id, changes, ctx.origin),
      remove: (id) =>
        deleteExpense(doc, id, ctx.origin) ? undo.lastStep() : null,
      undoRemove: packingActions.undoRemove,
      onLocalChange: packingActions.onLocalChange,
      setBudget: (next) => void setBudget(doc, next, ctx.origin),
      // 보낸 돈(결정 0100). 적기와 지우기는 되돌리기 단계를 돌려주어 알림의 되돌리기가 쓴다.
      // 받았다는 확인은 되돌리기에 담기지 않는다.
      pay: (payment) => {
        const id = recordPayment(doc, payment, ctx);
        const step = id === null ? null : undo.lastStep();
        return id === null || step === null ? null : { id, step };
      },
      receive: (id) => {
        confirmPayment(doc, id, { participantId: ctx.participantId });
      },
      removePayment: (id) =>
        deletePayment(doc, id, ctx.origin) ? undo.lastStep() : null,
    }),
    [doc, ctx, undo, packingActions],
  );
  const ledgerButton = (
    <button
      type="button"
      className="btn"
      aria-expanded={panel?.type === "ledger"}
      onClick={() =>
        setPanel((current) =>
          current?.type === "ledger" ? null : { type: "ledger" },
        )
      }
    >
      가계부
    </button>
  );

  const showPin = (pinId: string) => {
    setSearchOpen(false);
    setPanel({ type: "pin", id: pinId });
    const pin = pins.find((p) => p.id === pinId);
    const position = pin ? drawablePositions([pin], places)[0] : undefined;
    if (map && position) {
      moveMap.toPin(pinId, position, undefined, coverOf(map, "card"));
    }
  };

  // 새 소식(결정 0067). 문서를 읽기만 한다. 커서나 남의 선택이 바뀔 때는 다시 계산하지 않는다.
  const newsEvents = useMemo(
    () =>
      readNews({
        pins,
        votes,
        comments,
        lodging,
        packing: readPackingChecks(doc, packing),
        payments,
        deleted: deletedPins.map((pin) => ({ pin, label: deletedLabel(pin) })),
        meId,
      }),
    [doc, pins, votes, comments, lodging, packing, payments, deletedPins, meId],
  );
  const news = useNews({
    tripId: trip.id,
    meId,
    events: newsEvents,
    seenComments,
    synced: state.status === "synced",
    open: panel?.type === "news",
    openStorage: services.openStorage,
  });
  const newsBell = (
    <NewsBell
      count={news.count}
      open={panel?.type === "news"}
      mobile={mobile}
      onClick={() => {
        news.onOpen();
        setPanel((current) =>
          current?.type === "news" ? null : { type: "news" },
        );
      }}
    />
  );

  const decisions = useMemo(
    () =>
      buildDecisions({
        pins,
        route,
        lodging,
        votes,
        dayCount: totalDays,
        ends: {
          cut: voteCut,
          text: (endsAt) =>
            formatVoteEnd(endsAt, timeZone, now(), deviceOffset(now())),
        },
      }),
    [pins, route, lodging, votes, totalDays, voteCut, timeZone, now],
  );
  const decisionsLeft = docReady ? openCount(decisions) : 0;
  const decisionsButton = (
    <button
      type="button"
      className="btn"
      aria-expanded={panel?.type === "decisions"}
      onClick={() =>
        setPanel((current) =>
          current?.type === "decisions" ? null : { type: "decisions" },
        )
      }
    >
      정할 것{" "}
      {decisionsLeft > 0 && (
        <span className="toolbar-count">{decisionsLeft}</span>
      )}
    </button>
  );

  const slotActions: SlotActions = {
    vote: voteRow,
    pick: (slotId, pinId, on) => {
      // 투표가 마감된 자리는 후보를 넣고 빼지 않는다. 늦게 그려진 단추도 여기서 막는다(결정 0097).
      const slot = pins.find((p) => p.id === slotId);
      if (slot && slotEnded(slot)) {
        return;
      }
      setSlotPick(doc, slotId, pinId, on, undo.origin);
    },
    choose: (slotId, pinId) => chooseForSlot(doc, slotId, pinId, ctx),
    clear: (slotId, pinId) => clearSlotChoice(doc, slotId, pinId, undo.origin),
    open: showPin,
  };
  /**
   * 후보 줄에 적을 투표 마감 글. 장소가 다른 자리의 투표를 따를 때만 적는다(결정 0097).
   * `context`는 그 줄을 그리는 자리다. 후보 탭이면 null이다
   */
  const voteNoteFor = (pinId: string, context: string | null) => {
    const end = placeEnds.get(pinId);
    if (!end?.slotId || end.slotId === context) {
      return null;
    }
    // 마감이 하나도 걸리지 않으면 무엇을 따르는지 적을 까닭이 없다.
    if (end.endsAt === null && (context !== null || candidatesEnd === null)) {
      return null;
    }
    const slot = pins.find((p) => p.id === end.slotId);
    if (!slot) {
      return null;
    }
    return voteEnded(pinId)
      ? `‘${slotTitle(slot)}’ 자리 투표가 마감됐어요`
      : `‘${slotTitle(slot)}’ 자리 투표를 따라요`;
  };
  /**
   * 핀 카드에 둘 마감 칸. 보기만 한다. 마감은 후보 탭이나 자리 칸에서 정한다.
   * 이름은 장소 이름으로 짓는다. 후보 탭의 칸과 함께 보여도 낭독기가 가린다
   */
  const placeVoteEndBox = (pin: Pin) => {
    const end = placeEnds.get(pin.id);
    if (end?.endsAt == null) {
      return null;
    }
    return (
      <VoteEndBox
        name={`${pinLabel(pin, places)} 투표`}
        end={{ endsAt: end.endsAt, by: null, at: null }}
        closed={voteEnded(pin.id)}
        canEdit={false}
        zone={timeZone}
        now={now}
        onSet={() => {}}
      />
    );
  };
  const renderSlot = (slot: Pin) => (
    <SlotCandidates
      key={slot.id}
      slot={slot}
      title={slotTitle(slot)}
      rows={byVotes(rowsFor(slot.slot?.picks ?? []))}
      options={slotOptions(slot, pins).map((pin) => ({
        id: pin.id,
        label: pinLabel(pin, places),
        category: pin.category,
      }))}
      elsewhere={(pinId) => {
        const pin = pins.find((p) => p.id === pinId);
        if (pin?.confirmed) {
          const day = route.dayOf.get(pinId);
          return day === undefined ? "이미 확정함" : `이미 Day ${day}에 있음`;
        }
        const other = pins.find(
          (p) => p.id !== slot.id && p.slot?.choice?.pinId === pinId,
        );
        return other ? `‘${slotTitle(other)}’ 자리로 정함` : null;
      }}
      participants={participants}
      meId={meId}
      canEdit={canEdit}
      actions={slotActions}
      voteEnd={
        <VoteEndBox
          name={`‘${slotTitle(slot)}’ 투표`}
          end={slot.slot?.ends ?? null}
          closed={slotEnded(slot)}
          canEdit={canEdit}
          zone={timeZone}
          now={now}
          onSet={(endsAt) =>
            setSlotVoteEnd(doc, slot.id, endsAt, { ...ctx, now })
          }
        />
      }
      ended={slotEnded(slot)}
      voteEnded={voteEnded}
      voteNote={(pinId) => voteNoteFor(pinId, slot.id)}
    />
  );
  /** 장소 카드에 둘 것. 정한 자리로 가거나, 어느 자리의 후보인지 고른다 */
  const renderPlaceSlots = (pin: Pin) => {
    const taken = pins.find((p) => p.id === pin.takenBy);
    if (taken) {
      return (
        <div className="slot-chosen" role="group" aria-label="정한 자리">
          <span>
            {placeInRoute(route, taken.id)} <strong>{slotTitle(taken)}</strong>{" "}
            자리로 정했어요.
          </span>
          <button
            type="button"
            className="btn small"
            onClick={() => showPin(taken.id)}
          >
            자리 보기
          </button>
        </div>
      );
    }
    const open = pins.filter((p) => p.slot?.choice === null);
    return canEdit && canFillSlot(pin) && open.length > 0 ? (
      <SlotPicker
        slots={open.map((slot) => ({
          id: slot.id,
          title: slotTitle(slot),
          where: placeInRoute(route, slot.id),
          picked: slot.slot?.picks.includes(pin.id) ?? false,
          ended: slotEnded(slot),
        }))}
        onPick={(slotId, on) => slotActions.pick(slotId, pin.id, on)}
      />
    ) : null;
  };
  const addSlot = (day: number, title: string) => {
    const id = createSlot(doc, { title, day }, ctx);
    setSearchOpen(false);
    setPanel({ type: "pin", id });
  };

  // 동선의 시계 단추. 카드를 열고 방문 시각 칸으로 데려간다.
  const timeOpens = useRef(0);
  const openTime = (pinId: string) => {
    showPin(pinId);
    timeOpens.current += 1;
    setPanel({ type: "pin", id: pinId, time: timeOpens.current });
  };

  // 댓글 알림(결정 0092). 서버와 맞춘 상태에서 쓴 댓글만 API 서버에 부탁한다.
  // 받는 사람은 문서에서 계산한다. 실패해도 다시 하지 않는다. 댓글은 이미 문서에 있다.
  const askCommentPush = (pinId: string, commentId: string) => {
    const push = services.push;
    if (push === null || state.status !== "synced") {
      return;
    }
    const request = commentPushRequest(doc, pinId, commentId, meId);
    if (request !== null) {
      push.notify(request).catch(() => undefined);
    }
  };

  // 알림으로 연 카드의 핀이 보이게 지도를 옮기고 주소에서 `pin`을 지운다.
  const revealLinkedPin = useEffectEvent((pinId: string) => {
    const pin = pins.find((p) => p.id === pinId);
    const position = pin ? drawablePositions([pin], places)[0] : undefined;
    if (map && position) {
      moveMap.toPin(pinId, position, undefined, coverOf(map, "card"));
    }
    onOpenPinDone?.();
  });
  useEffect(() => {
    if (linkedPin !== null) {
      revealLinkedPin(linkedPin);
    }
  }, [linkedPin]);

  // 지도의 핀을 누르면 카드만 연다. 휴대폰에서 그 핀이 카드에 가려질 자리면 지도도 옮긴다.
  // 남을 따라가는 중이면 지도를 옮기지 않는다. 핀을 누르는 것으로 따라가기가 멈추지 않는다(결정 0048).
  const openPin = (pinId: string) => {
    const pin = pins.find((p) => p.id === pinId);
    const position = pin ? drawablePositions([pin], places)[0] : undefined;
    const cover = map ? coverOf(map, "card") : undefined;
    if (map && position && cover && follow.state.leader === null) {
      const { clientWidth: width, clientHeight: height } = map.container;
      if (!isPinClear(map.toPoint(position), { width, height }, cover)) {
        showPin(pinId);
        return;
      }
    }
    setPanel({ type: "pin", id: pinId });
  };

  // 붙여넣기에서 '지도에서 직접 찍기'를 고른 줄이 있으면 그 줄의 자리로 쓴다(F-11).
  const placeForPaste = useEffectEvent(
    (latlng: LatLng) => panel?.type === "paste" && pasteReview.placeAt(latlng),
  );

  // 휴대폰에서 방금 찍은 핀이 카드에 가려질 자리면 지도를 옮긴다. 그사이 카드를 닫았으면 그대로 둔다.
  const revealPin = useEffectEvent((pinId: string) => {
    if (mobile && panel?.type === "pin" && panel.id === pinId) {
      openPin(pinId);
    }
  });

  // 우클릭하거나 길게 누르면 그 자리에 직접 핀을 만든다(F-04).
  useEffect(() => {
    if (!map || !canEdit) {
      return;
    }
    return map.onContextMenu((latlng) => {
      if (!isLatLng(latlng)) {
        return;
      }
      clearSearch();
      if (placeForPaste(latlng)) {
        return;
      }
      const id = createDroppedPin(doc, { position: latlng }, ctx);
      setPanel({ type: "pin", id });
      // 누르는 동안에는 지도를 옮기지 않는다. 손을 뗀 뒤에 본다(결정 0048).
      afterRelease(() => revealPin(id));
    });
  }, [map, canEdit, doc, ctx, clearSearch, afterRelease]);

  /** 붙여넣기를 연다. 앞의 결과에 할 일이 남지 않았으면 입력칸부터 보여 준다 */
  const openPaste = (category?: Category) => {
    setPasteSummary(null);
    if (isPasteDone(pasteState, (placeId) => pinnedByPlace.has(placeId))) {
      pasteReview.reset();
    }
    setPhotoSummary(null);
    if (isPhotoDone(photoState)) {
      photoReview.reset();
    }
    setPanel({ type: "paste", ...(category ? { category } : {}) });
  };

  const chooseTab = (next: number) => {
    setAddDay(null);
    setTab(next);
    // 고른 Day만 남으므로 그 Day가 보이게 지도도 맞춘다. 남을 따라가는 중이면 그 사람의 지도를 지킨다.
    const isDay = days.some((d) => d.number === next);
    if (
      !map ||
      follow.state.leader !== null ||
      !(isDay || next === ALL_TAB) ||
      lodgingOpen
    ) {
      return;
    }
    const { positions, part } = tabPositions(isDay ? next : null);
    if (positions.length === 0) {
      return;
    }
    (part ? moveMap.toDay : moveMap.toAll)(
      positions,
      mobile
        ? sheetFitPadding(sheet, window.innerHeight)
        : besideCard(cardRef.current, map.container),
    );
  };
  // 묶음을 누르면 묶인 핀이 모두 보이게 확대한다(결정 0074). 맞춘 자리는 카카오 좌표에서 나와 보내지 않는다.
  const openCluster = (cluster: PinCluster) => {
    if (!map) {
      return;
    }
    moveMap.toDay(
      cluster.positions,
      mobile
        ? sheetFitPadding(sheet, window.innerHeight)
        : besideCard(cardRef.current, map.container),
    );
  };
  const focusSearch = () => {
    if (mobile) {
      setSearchOpen(true);
    } else {
      document
        .querySelector<HTMLInputElement>('.trip-card input[type="search"]')
        ?.focus();
    }
  };
  /** Day 아래의 `장소 넣기`. 검색칸으로 데려가고, 찾은 장소를 그 Day에 넣게 한다 */
  const startAdd = (day: number) => {
    setAddDay(day);
    focusSearch();
  };

  // 한 글자 단축키(결정 0057). 단추가 하는 일을 부르기만 한다. 붙여넣기와 준비물과 가계부는 닫으면 적던 글이 사라져서 P와 L이 바꾸지 않는다.
  const cardVoted = (votes.get(selectedPin?.id ?? "") ?? []).some(
    (v) => v.participantId === meId,
  );
  const shortcuts = useShortcuts({
    mobile,
    canEdit,
    board,
    pageOpen: panel?.type === "page",
    tabs: tripTabNumbers(days),
    tab,
    onTab: chooseTab,
    onView: setView,
    onPaste: () =>
      canSearch &&
      panel?.type !== "paste" &&
      panel?.type !== "packing" &&
      panel?.type !== "ledger" &&
      openPaste(),
    onLodging: () =>
      panel?.type !== "lodging" &&
      panel?.type !== "paste" &&
      panel?.type !== "packing" &&
      panel?.type !== "ledger" &&
      toggleLodging(),
    onVote:
      selectedPin &&
      selectedPin.confirmed === undefined &&
      selectedPin.takenBy === undefined
        ? () => {
            const label = pinLabel(selectedPin, places);
            if (voteEnded(selectedPin.id)) {
              return `${label} 투표는 마감됐어요.`;
            }
            voteRow(selectedPin.id, !cardVoted);
            return cardVoted
              ? `${label} 투표를 취소했어요.`
              : `${label}에 투표했어요.`;
          }
        : null,
  });

  const canOpenPage = (pinId: string) =>
    services.pages && pageDocumentName(trip.id, pinId) !== null;

  /** 한 Day를 그리는 데 쓰는 것. 전체, Day 탭, 오늘이 같은 것을 쓴다 */
  const dayData = (day: TripDay) => {
    const plan = dayPlan(route, lodging, day.number);
    const segments = planSegments(plan, pins, places);
    return {
      day,
      rows: dayRows(day.number),
      start: lodgingRow(plan.start),
      end: lodgingRow(plan.end),
      legs: planLegs(plan, pins, places),
      segments,
      schedule: scheduleInput(
        plan,
        pins,
        segments,
        dayStarts.get(day.number) ?? null,
      ),
    };
  };
  const routeProps = {
    selectedId,
    // 휴대폰에서는 동선을 보기만 한다. 순서는 넓은 화면에서 바꾼다(결정 0035).
    canEdit: canEdit && !mobile,
    drag: routeDrag,
    grip,
    onSelect: showPin,
    onTime: canEdit ? openTime : undefined,
    onRetry: retryRow,
  };
  const renderAdd = (day: number) =>
    canSearch && (
      <DayAdd
        key={`add-${day}`}
        day={day}
        onPlace={() => startAdd(day)}
        onSlot={(title) => addSlot(day, title)}
      />
    );

  const renderToday = (day: TripDay) => {
    return (
      <TodayPanel
        {...dayData(day)}
        ready={docReady}
        travelTimes={travelTimes}
        legTimes={legTimes}
        onLegTime={writeLegTime}
        pins={pins}
        color={dayColor(day.number)}
        visited={visited}
        canEdit={canEdit}
        now={now}
        timeZone={timeZone}
        onVisited={visitedStore.toggle}
        onSelect={showPin}
        onRetry={retryRow}
        pageOpener={(id) =>
          canOpenPage(id) ? () => setPanel({ type: "page", id }) : null
        }
      />
    );
  };

  const hint = toolbarHint({
    undoNote,
    pastePlacing,
    mobile,
    board,
    settled: pins.length >= SETTLED_PINS,
    noMap,
  });
  const tripHeader = (
    <TripHeader
      trip={trip}
      status={!mobile && <ConnectionBadge state={state} offline={offline} />}
      onExport={() => setPanel({ type: "export" })}
      onRecap={() => setPanel({ type: "recap" })}
      {...((canEdit && onSaveTrip) || owner
        ? { onOpenSettings: () => setPanel({ type: "settings" }) }
        : {})}
    />
  );
  const viewToggle = !mobile && (
    <button
      type="button"
      className="btn"
      title={shortcuts.hint("board")}
      onClick={() => setView(board ? "map" : "board")}
    >
      {board ? "지도 보기" : "보드 보기"}
    </button>
  );
  const lodgingButton = (
    <button
      type="button"
      className="btn"
      aria-expanded={panel?.type === "lodging"}
      title={shortcuts.hint("lodging")}
      onClick={() => toggleLodging()}
    >
      숙소
    </button>
  );
  const pasteButton = canSearch && (
    <button
      type="button"
      className="btn"
      aria-expanded={panel?.type === "paste"}
      title={shortcuts.hint("paste")}
      onClick={() => (panel?.type === "paste" ? setPanel(null) : openPaste())}
    >
      붙여넣기
    </button>
  );
  const undoButtons = canEdit && (
    <div className="toolbar-group">
      <UndoButton
        kind="undo"
        disabled={!canUndo}
        hint={shortcuts.hint("undo")}
        onClick={() => runUndo("undo")}
      />
      <UndoButton
        kind="redo"
        disabled={!canRedo}
        hint={shortcuts.hint("redo")}
        onClick={() => runUndo("redo")}
      />
    </div>
  );
  // 휴대폰에서 화면 가득 여는 패널은 지도 위 상태 띠를 덮는다. 패널 안에 같은 상태를 둔다.
  const panelStatus = mobile && (
    <PanelStatus
      state={state}
      canEdit={canEdit}
      offline={offline}
      onReconnect={() => connection.reconnect()}
    />
  );
  const searchView = canSearch && (
    <SearchBox
      text={searchText}
      state={searchState}
      pinnedByPlace={pinnedByPlace}
      onText={changeSearch}
      onLeave={() => {
        if (!mobile && searchText === "") {
          setAddDay(null);
        }
      }}
      onFocusPlace={focusPlace}
      onAdd={(place) => addPlace(place)}
      day={addDay ?? focusDay}
      dayFirst={addDay !== null}
      onAddToDay={addPlace}
      source={services.searchSource}
      onShowPin={showPin}
      onMore={() => searchBox.loadMore()}
      onRetry={() => searchBox.retry()}
      onSubmit={() => searchBox.submit()}
    />
  );

  return (
    // 핀 카드, 핀 페이지, 오늘 모드가 해외 여행의 지도 링크를 고른다(결정 0088).
    // 핀 카드와 동선이 해외 장소의 영업시간을 읽는다(결정 0105).
    <TripScreenContexts overseas={overseas} placeHours={placeHours}>
      {/* 화면 전체가 main 랜드마크다. 지도 위 툴바와 패널도 랜드마크 안에 든다(결정 0111) */}
      <main
        className="trip-screen"
        data-layer={mobile ? layer : undefined}
        data-view={board ? "board" : undefined}
        style={
          {
            ...(mobile ? { "--status-bottom": `${statusBottom}px` } : {}),
            ...(sheetDrag.height !== null
              ? { "--sheet-h": `${sheetDrag.height}px` }
              : {}),
          } as CSSProperties
        }
      >
        {/* DOM에서 지도가 일정보다 앞이라 Tab이 핀을 모두 지나야 일정에 닿는다. 초점이 오면 보인다(결정 0111) */}
        <button
          type="button"
          className="btn skip-link"
          onClick={() => cardRef.current?.focus()}
        >
          일정으로 건너뛰기
        </button>
        <div className="trip-map">
          <MapCanvas
            loadMap={loadMap}
            {...(initialView ? { initialView } : {})}
            onReady={setMap}
            {...(offline
              ? { failedNote: null, onFailed: showListInstead }
              : {})}
          >
            {(view) => (
              <>
                <CircleLayer map={view} circles={circles} />
                <LineLayer map={view} lines={lines} />
                <PinLayer
                  map={view}
                  pins={views}
                  onOpenCluster={focusDay === null ? openCluster : undefined}
                  linked={pinLink}
                  onSelect={(id) => {
                    if (!isPreviewPinId(id) && id !== CENTER_PIN_ID) {
                      revealing.current = id;
                      openPin(id);
                    }
                  }}
                  onHover={(id, on) => {
                    if (on) {
                      pinLink.enter(id);
                    } else {
                      pinLink.leave(id);
                    }
                  }}
                  {...dragHandlers}
                />
                {awareness && (
                  <CursorLayer
                    map={view}
                    awareness={awareness}
                    onGoTo={moveMap.toCursor}
                    insets={mobile ? cursorInsets : undefined}
                  />
                )}
                <CursorChat
                  map={view}
                  session={chat.session}
                  at={dragPresence.at}
                  color={me?.color ?? "var(--accent)"}
                />
              </>
            )}
          </MapCanvas>
        </div>

        <section
          ref={cardRef}
          className="trip-card card"
          {...{ [SCROLL_COLUMN]: "" }}
          tabIndex={-1}
          data-sheet={mobile ? sheet : undefined}
          aria-label={mobile ? "일정 시트" : "일정"}
        >
          {mobile && (
            <SheetHandle
              size={sheet}
              onSize={setSheet}
              handlers={sheetDrag.handlers}
            />
          )}
          {tripHeader}
          {mobile && <ConnectionBadge state={state} offline={offline} />}
          {!mobile && searchView}
          {mobile && todayNumber !== null && (
            <TodaySwitch mode={sheetMode} onMode={setSheetMode} />
          )}
          <PinLinkContext value={pinLink}>
            <TripTabs
              days={days}
              today={showToday ? renderToday : null}
              selected={tab}
              onSelect={chooseTab}
              dropTarget={routeDrag?.target ?? null}
              candidates={
                <CandidatesTab
                  candidates={candidateRows}
                  unscheduled={unscheduledRows}
                  selectedId={selectedId}
                  participants={participants}
                  meId={meId}
                  canEdit={canEdit}
                  onSelect={showPin}
                  onRetry={retryRow}
                  onVote={(row, on) => voteRow(row.id, on)}
                  voteEnd={
                    <VoteEndBox
                      name="후보 투표"
                      end={candidatesEnd}
                      closed={candidatesEnded}
                      canEdit={canEdit}
                      zone={timeZone}
                      now={now}
                      onSet={(endsAt) =>
                        setCandidatesVoteEnd(doc, endsAt, { ...ctx, now })
                      }
                    />
                  }
                  ended={candidatesEnded}
                  voteEnded={(row) => voteEnded(row.id)}
                  voteNote={(row) => voteNoteFor(row.id, null)}
                  followsList={(row) => !placeEnds.get(row.id)?.slotId}
                  {...(canEdit && !mobile
                    ? {
                        unscheduledGrip: (row: PinRow) => (
                          <span
                            className={
                              routeDrag?.pinId === row.id
                                ? "route-grip dragging"
                                : "route-grip"
                            }
                            aria-hidden="true"
                            {...grip(row.id, row.label)}
                          >
                            <GripIcon />
                          </span>
                        ),
                      }
                    : {})}
                />
              }
              candidateCount={candidateRows.length}
              renderAll={() => (
                <TripOverview
                  days={days.map(dayData)}
                  travelTimes={travelTimes}
                  legTimes={legTimes}
                  onDay={chooseTab}
                  onStep={stepStop}
                  renderAdd={renderAdd}
                  {...routeProps}
                />
              )}
              renderDay={(day) => {
                const { rows, start, end, legs, segments, schedule } =
                  dayData(day);
                return (
                  <>
                    {mobile && (
                      <p className="sheet-summary">
                        {daySummary({
                          day: day.number,
                          date: formatDate(day.date),
                          places: rows.length,
                          meters: knownMeters(legs),
                        })}
                      </p>
                    )}
                    <DayTravel
                      store={travelTimes}
                      segments={segments}
                      manual={legTimes}
                      onManual={writeLegTime}
                    >
                      {(travel) => (
                        <DaySchedule
                          key={day.number}
                          input={schedule}
                          timeOf={travel.timeOf}
                          canEdit={canEdit}
                          onStart={(minutes) =>
                            setDayStart(doc, day.number, minutes, undo.origin)
                          }
                        >
                          {(times) => (
                            <DayRoute
                              {...routeProps}
                              times={times}
                              day={day.number}
                              rows={rows}
                              start={start}
                              end={end}
                              legs={legs}
                              travel={travel}
                              color={dayColor(day.number)}
                              onStep={(pinId, delta) =>
                                stepStop(day.number, pinId, delta)
                              }
                            />
                          )}
                        </DaySchedule>
                      )}
                    </DayTravel>
                    {canEdit && (
                      <DayTidy
                        key={`tidy-${day.number}`}
                        day={day.number}
                        dayCount={totalDays}
                        pins={pins}
                        route={route}
                        lodging={lodging}
                        dayStarts={dayStarts}
                        places={places}
                        onPreview={setTidyPath}
                        onApply={(tidy) => reorderDay(doc, tidy, undo.origin)}
                      />
                    )}
                    {renderAdd(day.number)}
                    {mobile && canEdit && rows.length > 1 && (
                      <p className="faint">
                        휴대폰에서는 줄을 끌어 옮길 수 없어요. 순서는 넓은
                        화면에서 바꿔요.
                      </p>
                    )}
                  </>
                );
              }}
            />
          </PinLinkContext>
        </section>

        {board && (
          <TripBoard
            header={tripHeader}
            days={days}
            candidates={candidateRows}
            unscheduled={unscheduledRows}
            route={route}
            lodging={lodging}
            lodgingStates={stayStates}
            dayStarts={dayStarts}
            pins={pins}
            places={places}
            votes={votes}
            comments={commentCounts}
            participants={participants}
            selections={remote.selections}
            selectedId={selectedId}
            canEdit={canEdit}
            onMove={(pinId, day, at) =>
              moveStop(doc, pinId, day, at.before, at.after, undo.origin)
            }
            onConfirm={(pinId, day, at) =>
              placePin(doc, pinId, day, at.before, at.after, ctx)
            }
            onClearDay={(pinId) => setPinDay(doc, pinId, null, undo.origin)}
            onSelect={showPin}
            onRetry={retryRow}
          />
        )}

        <TripStatus
          state={state}
          canEdit={canEdit}
          offline={offline}
          onReconnect={() => connection.reconnect()}
          onBottom={setStatusBottom}
        >
          {noMap && (
            <p className="follow-note" role="status" aria-label="지도">
              {OFFLINE_MAP_NOTE}
            </p>
          )}
          {chat.note !== null && (
            <p className="follow-note" role="status" aria-label="커서 채팅">
              {chat.note}
            </p>
          )}
          {mobile && (
            <p className="map-hint" role="status">
              {hint}
            </p>
          )}
          <FollowStatus state={follow.state} onStop={follow.stop} />
        </TripStatus>
        <FollowFrame leader={follow.state.leader} />
        {shouldShowStartGuide({
          pinCount: pins.length,
          everSynced,
          canEdit,
          panelOpen: panel !== null || board,
          searching: searchState.status !== "idle",
          dismissed: guideClosed,
        }) && (
          <StartGuide
            mobile={mobile}
            onSearch={focusSearch}
            onPaste={() => openPaste()}
            {...(owner !== null
              ? { onInvite: () => setPanel({ type: "people" }) }
              : {})}
            onClose={() => setGuideClosed(true)}
          />
        )}

        {routeDrag && (
          <div
            className="route-drag-ghost"
            style={{ left: routeDrag.x, top: routeDrag.y }}
            aria-hidden="true"
          >
            {routeDrag.label}
          </div>
        )}

        <div className="trip-top-right">
          {awareness && (
            <PresenceAvatars
              awareness={awareness}
              followingId={follow.state.leader?.id ?? null}
              onFollow={follow.toggle}
            />
          )}
          {!mobile && newsBell}
          <button
            type="button"
            className="btn"
            aria-expanded={panel?.type === "people"}
            onClick={() =>
              setPanel((current) =>
                current?.type === "people" ? null : { type: "people" },
              )
            }
          >
            {owner !== null ? "초대" : "참여자"}
          </button>
        </div>

        {mobile && (
          <MobileTopBar
            trip={trip}
            awareness={awareness}
            bell={newsBell}
            peopleLabel={owner !== null ? "초대" : "참여자"}
            peopleOpen={panel?.type === "people"}
            onPeople={() =>
              setPanel((current) =>
                current?.type === "people" ? null : { type: "people" },
              )
            }
          />
        )}
        {mobile && canSearch && (
          <MobileAddButton onClick={() => setSearchOpen(true)} />
        )}
        {mobile && searchOpen && (
          <FocusPanel
            focus={panelFocus}
            label="장소 검색"
            className="screen mobile-search"
            initial='input[type="search"]'
            onKeyDown={(event) => {
              // 입력칸에 글이 있으면 Esc는 글만 지운다. 한 번 더 누르면 닫는다.
              if (
                event.key === "Escape" &&
                !(isTextTarget(event.target) && searchText !== "")
              ) {
                closeSearch();
              }
            }}
          >
            <MobileScreenHead title="장소 검색" onBack={closeSearch} />
            {panelStatus}
            {searchView}
            <p className="faint">
              찾는 곳이 없으면 지도를 길게 눌러 직접 찍어요.
            </p>
          </FocusPanel>
        )}

        {panel?.type === "people" && (
          <InviteDialog
            tripTitle={trip.title}
            participants={participants}
            meId={meId}
            onlineIds={onlineIds}
            owner={owner}
            follow={{
              leaderId: follow.state.leader?.id ?? null,
              onToggle: follow.toggle,
            }}
            {...(leaveTool ? { leave: leaveTool } : {})}
            onClose={() => setPanel(null)}
          />
        )}
        {panel?.type === "settings" && (
          <TripSettingsDialog
            trip={trip}
            participants={participants}
            meId={meId}
            onlineIds={onlineIds}
            owner={owner}
            copySource={
              everSynced
                ? { status: "ready", doc: connection.doc }
                : { status: "loading" }
            }
            onClose={() => setPanel(null)}
            {...(canEdit && onSaveTrip
              ? {
                  onSave: onSaveTrip,
                  impactOf: (values: TripFormValues) =>
                    periodImpact(
                      route,
                      lodging,
                      values.startDate,
                      values.endDate,
                    ),
                }
              : {})}
          />
        )}
        {panel?.type === "export" && (
          <ExportDialog
            ready={docReady}
            trip={trip}
            pins={pins}
            route={route}
            lodging={lodging}
            dayStarts={dayStarts}
            legTimes={legTimes}
            onClose={() => setPanel(null)}
          />
        )}
        {panel?.type === "recap" && (
          <RecapDialog
            ready={docReady}
            trip={trip}
            pins={pins}
            route={route}
            lodging={lodging}
            dayStarts={dayStarts}
            participants={participants}
            owner={owner !== null}
            photosSource={services.recapPhotos}
            linkApi={services.recapLink}
            onClose={() => setPanel(null)}
          />
        )}
        {panel?.type === "paste" && canEdit && (
          <FocusPanel focus={panelFocus} label="붙여넣기" className="wide">
            {panelStatus}
            <PastePanel
              state={pasteState}
              textAvailable={services.preview !== null}
              photo={{
                state: photoState,
                review: photoReview,
                summary: photoSummary,
                onPick: (files) => pickPhotos(files, panel.category),
                onAdd: addPhotos,
                onFocusSpot: viewPasteSpot,
                findAddress,
              }}
              review={pasteReview}
              pinnedByPlace={pinnedByPlace}
              pinIds={pinIds}
              summary={pasteSummary}
              onAdd={addPasted}
              onStartPlacing={(key) => {
                if (key !== null) {
                  clearSearch();
                  setView("map");
                }
                pasteReview.startPlacing(key);
              }}
              onFocusPlace={focusPlace}
              onViewPlace={(place) =>
                viewPasteSpot({ lat: place.lat, lng: place.lng })
              }
              onShowPin={showPin}
              onClose={() => setPanel(null)}
              {...(panel.category ? { category: panel.category } : {})}
            />
          </FocusPanel>
        )}
        {panel?.type === "lodging" && (
          <FocusPanel
            focus={panelFocus}
            label="숙소 비교"
            className="lodging-wide"
          >
            {panelStatus}
            <LodgingPanel
              rows={lodgingRows}
              lodging={lodging}
              days={days}
              startDate={trip.startDate}
              endDate={trip.endDate}
              participants={participants}
              meId={meId}
              canEdit={canEdit}
              hasCenter={center !== null}
              onlyLodging={onlyLodging}
              radius={lodgingRadius}
              findStation={services.nearestStation}
              stationSource={services.stationSource}
              onOnlyLodging={setOnlyLodging}
              onRadius={setLodgingRadius}
              onFocusRow={setRadiusFocus}
              onPaste={() => openPaste("lodging")}
              onSelect={showPin}
              onRetry={(row) => {
                const pin = pins.find((p) => p.id === row.id);
                if (pin?.kind === "kakao") {
                  lookupStore.retry(pin.kakao);
                }
              }}
              onVote={voteRow}
              voteEnded={voteEnded}
              onPrice={(pinId, price) =>
                setPinPrice(doc, pinId, price, undo.origin)
              }
              onMemo={(pinId, memo) =>
                setPinMemo(doc, pinId, memo, undo.origin)
              }
              onConfirm={(pinId, nights) =>
                confirmLodging(doc, pinId, nights, {
                  participantId: meId,
                  origin: undo.origin,
                })
              }
              onUnconfirm={(pinId, nights) =>
                unconfirmLodging(doc, pinId, nights, undo.origin)
              }
              onClose={() => setPanel(null)}
            />
          </FocusPanel>
        )}
        {panel?.type === "packing" && (
          <FocusPanel focus={panelFocus} label="준비물 목록" className="wide">
            {panelStatus}
            <PackingPanel
              items={packing}
              ready={docReady}
              participants={participants}
              meId={meId}
              canEdit={canEdit}
              actions={packingActions}
              onClose={() => setPanel(null)}
            />
          </FocusPanel>
        )}
        {panel?.type === "ledger" && (
          <FocusPanel focus={panelFocus} label="공동 가계부" className="wide">
            {panelStatus}
            <LedgerPanel
              expenses={expenses}
              budget={budget}
              payments={payments}
              ready={docReady}
              title={trip.title}
              days={days}
              participants={participants}
              meId={meId}
              canEdit={canEdit}
              currency={countryCurrency(country)}
              rates={rates}
              actions={ledgerActions}
              onClose={() => setPanel(null)}
            />
          </FocusPanel>
        )}
        {panel?.type === "news" && (
          <FocusPanel focus={panelFocus} label="새 소식" className="wide">
            {panelStatus}
            <NewsPanel
              news={news}
              names={{
                pinName: (pinId) => {
                  const pin = pins.find((p) => p.id === pinId);
                  return pin ? pinLabel(pin, places) : "지운 장소";
                },
                slotTitle: (pinId) => {
                  const pin = pins.find((p) => p.id === pinId);
                  return pin ? slotTitle(pin) : "";
                },
                participants,
                meId,
              }}
              ready={docReady}
              onPin={(pinId) => {
                news.onVisit();
                showPin(pinId);
              }}
              onPacking={() => {
                news.onVisit();
                setPanel({ type: "packing" });
              }}
              onLedger={() => {
                news.onVisit();
                setPanel({ type: "ledger" });
              }}
              onDeleted={() => {
                news.onVisit();
                setPanel({ type: "deleted" });
              }}
              onClose={() => setPanel(null)}
              footer={
                services.push !== null && !offline ? (
                  <PushSettings
                    tripId={trip.id}
                    api={services.push}
                    openStorage={services.openStorage}
                  />
                ) : null
              }
            />
          </FocusPanel>
        )}
        {panel?.type === "deleted" && (
          <FocusPanel focus={panelFocus} label="지운 장소" className="wide">
            {panelStatus}
            <DeletedPanel
              pins={deletedPins}
              ready={docReady}
              participants={participants}
              canEdit={canEdit}
              synced={state.status === "synced"}
              onRestore={(pinId) =>
                restorePin(doc, pinId, {
                  origin: undo.origin,
                  dayCount: totalDays,
                })
              }
              onShow={showPin}
              onClose={() => setPanel(null)}
            />
          </FocusPanel>
        )}
        {panel?.type === "decisions" && (
          <FocusPanel focus={panelFocus} label="정할 것 목록" className="wide">
            {panelStatus}
            <DecisionPanel
              decisions={decisions}
              ready={docReady}
              canEdit={canEdit}
              openId={openSlotId}
              nightText={(night) => nightText(days, night)}
              onToggle={(slotId) => {
                const opening = openSlotId !== slotId;
                setOpenSlotId(opening ? slotId : null);
                // 그 자리가 있는 Day의 동선을 함께 보여 준다. 전체 탭에는 이미 보인다.
                const day = route.dayOf.get(slotId);
                if (
                  opening &&
                  day !== undefined &&
                  day !== tab &&
                  tab !== ALL_TAB
                ) {
                  chooseTab(day);
                }
              }}
              onLodging={toggleLodging}
              onClose={() => setPanel(null)}
              renderSlot={(slotId) => {
                const slot = pins.find((p) => p.id === slotId);
                return slot ? renderSlot(slot) : null;
              }}
            />
          </FocusPanel>
        )}
        {selectedPin && panel?.type === "page" && (
          <FocusPanel
            key={`page:${selectedPin.id}`}
            focus={panelFocus}
            label="핀 페이지"
            className="pin-page-panel"
          >
            {mobile && (
              <PanelStatus
                viewOnly
                state={state}
                canEdit={canEdit}
                onReconnect={() => connection.reconnect()}
              />
            )}
            <PinPageLoader
              tripId={trip.id}
              documentName={pageDocumentName(trip.id, selectedPin.id) ?? ""}
              token={token}
              pin={selectedPin}
              label={pinLabel(selectedPin, places)}
              place={foundPlace(selectedPin, places)}
              located={pinLocated(selectedPin, places)}
              canEdit={canEdit}
              me={me}
              tripDoc={doc}
              participants={participants}
              findAddress={findAddress}
              onBack={() => setPanel({ type: "pin", id: selectedPin.id })}
              onClose={() => setPanel(null)}
            />
          </FocusPanel>
        )}
        {selectedPin && panel?.type === "pin" && (
          <FocusPanel
            key={`pin:${selectedPin.id}`}
            focus={panelFocus}
            label="핀 카드"
          >
            <PinCard
              pin={selectedPin}
              label={pinLabel(selectedPin, places)}
              place={foundPlace(selectedPin, places)}
              located={pinLocated(selectedPin, places)}
              participants={participants}
              meId={meId}
              voters={(votes.get(selectedPin.id) ?? []).map(
                (v) => v.participantId,
              )}
              day={route.dayOf.get(selectedPin.id) ?? null}
              days={days}
              canEdit={canEdit}
              findAddress={findAddress}
              onRename={(name) =>
                renamePin(doc, selectedPin.id, name, undo.origin)
              }
              onMemo={(memo) =>
                setPinMemo(doc, selectedPin.id, memo, undo.origin)
              }
              onCategory={(category) =>
                setPinCategory(doc, selectedPin.id, category, undo.origin)
              }
              onVote={(on) => voteRow(selectedPin.id, on)}
              voteEnded={voteEnded(selectedPin.id)}
              voteEnd={placeVoteEndBox(selectedPin)}
              voteHint={shortcuts.hint("vote")}
              onConfirm={(day) =>
                confirmPin(doc, selectedPin.id, day, {
                  participantId: meId,
                  origin: undo.origin,
                })
              }
              onSetDay={(day) =>
                setPinDay(doc, selectedPin.id, day, undo.origin)
              }
              onUnconfirm={() => unconfirmPin(doc, selectedPin.id, undo.origin)}
              onStay={(minutes) =>
                setPinStay(doc, selectedPin.id, minutes, undo.origin)
              }
              onArriveAt={(at) =>
                setPinArriveAt(doc, selectedPin.id, at, undo.origin)
              }
              focusTime={panel.time}
              onDelete={() => {
                deletePin(doc, selectedPin.id, ctx);
                setPanel(null);
              }}
              onClose={() => setPanel(null)}
              lodging={
                <LodgingNote
                  state={stayStates.get(selectedPin.id) ?? null}
                  onOpen={() => setPanel({ type: "lodging" })}
                />
              }
              slotSection={
                selectedPin.slot
                  ? renderSlot(selectedPin)
                  : renderPlaceSlots(selectedPin)
              }
              commentCount={pinComments.length}
              comments={
                <PinComments
                  comments={pinComments}
                  isUnread={(comment) => isUnread(comment, seenComments, meId)}
                  participants={participants}
                  meId={meId}
                  canEdit={canEdit}
                  canDelete={(comment) =>
                    canEdit &&
                    canDeleteComment(comment, meId, me?.owner === true)
                  }
                  draft={commentDrafts.get(selectedPin.id)}
                  onDraft={(text) => commentDrafts.set(selectedPin.id, text)}
                  onAdd={(text) => {
                    const commentId = crypto.randomUUID();
                    const result = addComment(doc, selectedPin.id, text, {
                      participantId: meId,
                      newId: () => commentId,
                    });
                    if (result === "added") {
                      askCommentPush(selectedPin.id, commentId);
                    }
                    return result;
                  }}
                  onDelete={(comment) =>
                    deleteComment(doc, comment.pinId, comment.id, undo.origin)
                  }
                  onSeen={commentsSeen.mark}
                />
              }
              {...(canOpenPage(selectedPin.id)
                ? {
                    onOpenPage: () =>
                      setPanel({ type: "page", id: selectedPin.id }),
                  }
                : {})}
            />
          </FocusPanel>
        )}

        {!canEdit && !mobile && (
          <div className="trip-toolbar" role="toolbar" aria-label="보기">
            {!board && (
              <button
                type="button"
                className="btn"
                aria-pressed={tab === CANDIDATES_TAB}
                onClick={() => chooseTab(CANDIDATES_TAB)}
              >
                후보 보기
              </button>
            )}
            {lodgingButton}
            {decisionsButton}
            {packingButton}
            {ledgerButton}
            {viewToggle}
            <ShortcutHelpButton shortcuts={shortcuts} />
          </div>
        )}
        {(canEdit || mobile) && (
          <div className="trip-toolbar" role="toolbar" aria-label="편집">
            {/* 휴대폰은 단추 줄이 넘쳐 옆으로 민다. 짐을 쌀 때 바로 보이게 준비물을 맨 앞에, 되돌리기를 맨 뒤에 둔다 */}
            {mobile ? (
              <>
                <div className="toolbar-group">
                  {packingButton}
                  {ledgerButton}
                  {decisionsButton}
                  {lodgingButton}
                  {pasteButton}
                </div>
                {undoButtons}
              </>
            ) : (
              <>
                {undoButtons}
                {pasteButton && (
                  <div className="toolbar-group">{pasteButton}</div>
                )}
                <div className="toolbar-group">
                  {lodgingButton}
                  {decisionsButton}
                  {packingButton}
                  {ledgerButton}
                </div>
                <div className="toolbar-group">
                  {viewToggle}
                  <ShortcutHelpButton shortcuts={shortcuts} />
                </div>
              </>
            )}
            {!mobile && (
              <span className="faint" role="status">
                {hint}
              </span>
            )}
            {mobile && pastePlacing && (
              <button
                type="button"
                className="btn"
                onClick={() => pasteReview.startPlacing(null)}
              >
                찍기 취소
              </button>
            )}
            {pastePeek && (
              <button
                ref={peekBack}
                type="button"
                className="btn"
                onClick={leavePastePeek}
              >
                붙여넣기로 돌아가기
              </button>
            )}
          </div>
        )}
        <ShortcutHelp shortcuts={shortcuts} canEdit={canEdit} />
      </main>
    </TripScreenContexts>
  );
}

/** 숙소 핀 카드의 확정 자리(F-13). 확정은 숙소 비교에서 밤을 골라 한다 */
function LodgingNote({
  state,
  onOpen,
}: {
  state: LodgingState | null;
  onOpen: () => void;
}) {
  return (
    <div
      className={
        state?.status === "confirmed"
          ? "pin-section confirmed-box"
          : "pin-section"
      }
    >
      {state?.status === "confirmed" ? (
        <strong>{state.nights.join("·")}박째 숙소로 정했어요</strong>
      ) : state?.status === "rejected" ? (
        <span className="faint">
          모든 밤의 숙소가 정해져서 탈락했어요. 표와 메모는 남아 있어요.
        </span>
      ) : (
        <span className="faint">숙소는 숙소 비교에서 밤을 골라 확정해요.</span>
      )}
      <button type="button" className="btn small" onClick={onOpen}>
        숙소 비교 열기
      </button>
    </div>
  );
}

/** 되돌리기와 다시 하기. 자리를 적게 쓰게 화살표만 그리고 이름은 낭독기와 도움말로 준다 */
function UndoButton({
  kind,
  disabled,
  hint,
  onClick,
}: {
  kind: "undo" | "redo";
  disabled: boolean;
  hint: string | undefined;
  onClick: () => void;
}) {
  const label = kind === "undo" ? "되돌리기" : "다시 하기";
  return (
    <button
      type="button"
      className="btn toolbar-undo"
      aria-label={label}
      title={hint ? `${label} · ${hint}` : label}
      disabled={disabled}
      onClick={onClick}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={kind === "redo" ? { transform: "scaleX(-1)" } : undefined}
      >
        <path d="M9 14L4 9l5-5" />
        <path d="M4 9h10a6 6 0 010 12h-3" />
      </svg>
    </button>
  );
}

/** 핀이 이만큼 있으면 툴바에서 지도에 찍는 방법을 더 알리지 않는다 */
const SETTLED_PINS = 3;
