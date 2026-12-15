import { isApiError } from "../api/client";
import type { TripAccess } from "./resolveTripAccess";

// 링크로 들어갈 수 없을 때의 안내(W52, 결정 0037).
// 입장 화면(`/join/{코드}`)과 여행 화면(`/trips/{id}`)이 같은 모양으로 보여 준다.
// 없는 여행은 여기가 아니라 없는 페이지(W53)로 보낸다.

export type LinkProblem =
  /** 초대가 없다(404). 주소가 잘렸거나 여행이 지워졌다. */
  | "inviteNotFound"
  /** 초대가 만료됐다(410). 만든 사람이 링크를 닫았다. */
  | "inviteExpired"
  /** 새로 받은 토큰까지 서버가 거절했다. */
  | "tokenRejected"
  /** 로그인하지 않았고 이 기기에 초대 코드도 없다. */
  | "needLogin"
  /** 로그인했지만 내 여행이 아니고 초대 코드도 없다. */
  | "notMine";

/** 초대 정보를 받다 난 오류가 다시 시도해도 같은 링크 문제인지. 아니면 null이다. */
export function inviteProblem(error: unknown): LinkProblem | null {
  if (isApiError(error, 404)) {
    return "inviteNotFound";
  }
  if (isApiError(error, 410)) {
    return "inviteExpired";
  }
  return null;
}

/** 토큰을 찾지 못한 결과가 링크 문제인지. 토큰을 찾았거나 입장 화면·없는 페이지로 갈 때는 null이다. */
export function accessProblem(access: TripAccess): LinkProblem | null {
  switch (access.kind) {
    case "login":
      return "needLogin";
    case "forbidden":
      return "notMine";
    default:
      return null;
  }
}

export type ReasonIcon = "expired" | "missing" | "removed" | "login" | "invite";

export interface LinkProblemView {
  title: string;
  lead: string;
  reasons: { icon: ReasonIcon; title: string; text: string }[];
  /** 카카오 로그인 버튼을 보일지. 만든 사람이 로그인하면 들어온다. */
  login: boolean;
  /** `다시 시도`를 보일지. 서버가 잠깐 아팠을 수도 있을 때만 둔다. */
  retry: boolean;
  /** 아래 버튼. 로그인했으면 내 여행 목록, 아니면 첫 화면이다. 둘 다 `/`다. */
  home: "내 여행으로 가기" | "처음 화면으로";
}

const TRIP_DELETED = {
  icon: "missing",
  title: "여행이 지워졌을 수 있어요",
  text: "여행을 만든 사람이 여행을 지우면 링크도 닫혀요.",
} as const;

const USE_INVITE = {
  icon: "invite",
  title: "초대받았다면",
  text: "받은 초대 링크로 다시 들어와 주세요.",
} as const;

export function linkProblemView(problem: LinkProblem): LinkProblemView {
  switch (problem) {
    case "inviteNotFound":
      return {
        title: "이 초대 링크로는 들어갈 수 없어요",
        lead: "없는 링크예요. 아래 두 가지 중 하나일 수 있어요.",
        reasons: [
          {
            icon: "missing",
            title: "주소 일부가 빠졌을 수 있어요",
            text: "받은 링크를 끝까지 복사했는지 확인해 주세요.",
          },
          TRIP_DELETED,
        ],
        login: false,
        retry: false,
        home: "처음 화면으로",
      };
    case "inviteExpired":
      return {
        title: "이 초대 링크로는 들어갈 수 없어요",
        lead: "이 링크는 더 쓸 수 없어요.",
        reasons: [
          {
            icon: "expired",
            title: "링크가 만료되었어요",
            text: "여행을 만든 사람이 링크를 새로 만들면 예전 링크는 닫혀요.",
          },
        ],
        login: false,
        retry: false,
        home: "처음 화면으로",
      };
    case "tokenRejected":
      return {
        title: "이 기기의 입장 정보가 맞지 않아요",
        lead: "아래 두 가지 중 하나일 수 있어요.",
        reasons: [
          {
            icon: "removed",
            title: "참여자에서 빠졌을 수 있어요",
            text: "여행을 만든 사람이 참여자 목록에서 뺐을 수 있어요.",
          },
          TRIP_DELETED,
        ],
        login: false,
        retry: true,
        home: "처음 화면으로",
      };
    case "needLogin":
      return {
        title: "이 여행에 들어가려면 확인이 필요해요",
        lead: "이 기기에는 이 여행의 입장 정보가 없어요.",
        reasons: [
          {
            icon: "login",
            title: "여행을 만든 사람이라면",
            text: "카카오로 로그인하면 바로 들어와요.",
          },
          USE_INVITE,
        ],
        login: true,
        retry: false,
        home: "처음 화면으로",
      };
    case "notMine":
      return {
        title: "이 여행에 들어갈 수 없어요",
        lead: "내가 만든 여행이 아니에요.",
        reasons: [USE_INVITE],
        login: false,
        retry: false,
        home: "내 여행으로 가기",
      };
  }
}
