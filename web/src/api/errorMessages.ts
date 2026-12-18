import { ApiError, NETWORK_ERROR_STATUS } from "./client";

// API 오류를 화면 글로 바꾼다. ProblemDetail의 `code`로 나눈다(docs/architecture.md의 '오류').

/** 오류가 어디서 났는가. 같은 404라도 초대와 여행의 안내가 다르다. */
export type ErrorContext =
  | "general"
  | "invite"
  | "trip"
  | "createTrip"
  | "updateTrip"
  | "join"
  | "photo"
  /** 만든 사람의 여행 관리: 초대 링크, 참여자 내보내기, 여행 지우기(결정 0036) */
  | "manage";

const SERVER_DOWN = "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
const UNKNOWN = "문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.";
const KAKAO_UNAVAILABLE =
  "지금은 장소를 찾을 수 없어요. 잠시 뒤 다시 시도해 주세요.";

export function errorMessage(
  error: unknown,
  context: ErrorContext = "general",
): string {
  if (!(error instanceof ApiError)) {
    return UNKNOWN;
  }
  // 502지만 API 서버는 살아 있다. 카카오가 답하지 않거나 한도를 넘었다.
  if (error.code === "KAKAO_UNAVAILABLE") {
    return KAKAO_UNAVAILABLE;
  }
  // 502·503이지만 API 서버는 살아 있다. AI 장소 뽑기가 꺼졌거나 Anthropic이 답하지 않는다(결정 0081).
  if (error.code === "AI_DISABLED") {
    return "지금은 AI로 장소를 뽑을 수 없어요. 장소 이름을 한 줄에 하나씩 붙여 넣어 주세요.";
  }
  if (error.code === "AI_UNAVAILABLE") {
    return "AI가 답하지 않았어요. 잠시 뒤 다시 시도해 주세요.";
  }
  // 502지만 API 서버는 살아 있다. 파일 저장소가 답하지 않는다.
  if (error.code === "STORAGE_UNAVAILABLE") {
    return "지금은 사진을 다룰 수 없어요. 잠시 뒤 다시 시도해 주세요.";
  }
  if (error.status === NETWORK_ERROR_STATUS || error.status >= 500) {
    return SERVER_DOWN;
  }
  switch (error.code) {
    case "VALIDATION":
      return context === "createTrip" ||
        context === "updateTrip" ||
        context === "join"
        ? "입력한 내용을 다시 확인해 주세요."
        : UNKNOWN;
    case "UNAUTHORIZED":
      return context === "trip"
        ? "이 기기의 입장 정보가 맞지 않아요. 다시 들어와 주세요."
        : "로그인이 끝났어요. 다시 로그인해 주세요.";
    case "FORBIDDEN":
      // 초대 링크로 만든 사람의 이름을 고르면 403이다(결정 0009).
      if (context === "join") {
        return "만든 사람은 카카오로 로그인해서 들어와요.";
      }
      if (context === "photo") {
        return "보기 권한으로는 사진을 올릴 수 없어요.";
      }
      if (context === "manage") {
        return "여행을 만든 사람만 할 수 있어요.";
      }
      return context === "updateTrip"
        ? "보기 권한으로는 여행 정보를 고칠 수 없어요."
        : "이 여행에 들어갈 수 없어요.";
    case "NOT_FOUND":
      if (context === "invite") {
        return "없는 초대 링크예요. 링크를 다시 확인해 주세요.";
      }
      if (context === "join") {
        return "고른 이름을 찾지 못했어요. 다시 골라 주세요.";
      }
      if (context === "manage") {
        return "이미 내보낸 사람이거나 없는 여행이에요.";
      }
      return "없는 여행이에요.";
    case "INVITE_EXPIRED":
      return "만료된 초대 링크예요. 만든 사람에게 새 링크를 받아 주세요.";
    case "COLOR_TAKEN":
      return "그 색은 방금 다른 사람이 골랐어요. 다른 색을 골라 주세요.";
    case "PHOTO_TOO_LARGE":
      return "사진이 너무 커요. 한 장에 5MB까지 올릴 수 있어요.";
    case "UNSUPPORTED_PHOTO":
      return "JPEG, PNG, WebP 사진만 올릴 수 있어요.";
    case "PHOTO_QUOTA_EXCEEDED":
      return "이 여행의 사진 용량을 다 썼어요. 더 올릴 수 없어요.";
    // 모든 여행의 사진이 서버의 상한에 닿았다(결정 0053). 이 여행에 자리가 있어도 그렇다.
    case "PHOTO_STORAGE_FULL":
      return "서버의 사진 자리가 다 찼어요. 지금은 사진을 더 올릴 수 없어요.";
    case "TRIP_LIMIT_EXCEEDED":
      return "가질 수 있는 여행 수를 다 채웠어요. 쓰지 않는 여행을 지우면 다시 만들 수 있어요.";
    // 호출 제한에 걸렸다(결정 0045). 얼마나 기다릴지는 Retry-After에 있지만 화면은 초를 보여 주지 않는다.
    case "TOO_MANY_REQUESTS":
      return "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.";
    // 이동 시간의 하루 몫을 다 썼다(결정 0050). 자정이 지나면 풀린다.
    case "ROUTE_QUOTA_EXCEEDED":
      return "오늘은 이동 시간을 더 볼 수 없어요. 내일 다시 볼 수 있어요.";
    // AI 장소 뽑기의 하루 몫을 서버 전체가 다 썼다(결정 0081). 자정이 지나면 풀린다.
    case "AI_QUOTA_EXCEEDED":
      return "오늘은 AI로 장소를 더 뽑을 수 없어요. 장소 이름을 한 줄에 하나씩 붙여 넣어 주세요.";
    case "NO_COLOR_LEFT":
      return "자리가 다 찼어요. 전에 들어왔다면 내 이름을 골라 주세요.";
    default:
      return UNKNOWN;
  }
}
