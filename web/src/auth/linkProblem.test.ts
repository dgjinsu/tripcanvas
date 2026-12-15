import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import {
  accessProblem,
  inviteProblem,
  linkProblemView,
  type LinkProblem,
} from "./linkProblem";

describe("inviteProblem", () => {
  it("404는 없는 초대, 410은 만료된 초대다", () => {
    expect(inviteProblem(new ApiError(404, "NOT_FOUND", null))).toBe(
      "inviteNotFound",
    );
    expect(inviteProblem(new ApiError(410, "INVITE_EXPIRED", null))).toBe(
      "inviteExpired",
    );
  });

  it("서버가 꺼졌거나 다른 오류면 링크 문제가 아니다", () => {
    expect(inviteProblem(new ApiError(0, null, null))).toBeNull();
    expect(inviteProblem(new ApiError(500, null, null))).toBeNull();
    expect(inviteProblem(new Error("x"))).toBeNull();
  });
});

describe("accessProblem", () => {
  it("로그인이 필요하거나 내 여행이 아니면 링크 문제다", () => {
    expect(accessProblem({ kind: "login" })).toBe("needLogin");
    expect(accessProblem({ kind: "forbidden" })).toBe("notMine");
  });

  it("입장 화면이나 없는 페이지로 가는 경우는 아니다", () => {
    expect(accessProblem({ kind: "join", inviteCode: "c" })).toBeNull();
    expect(accessProblem({ kind: "notFound" })).toBeNull();
  });
});

describe("linkProblemView", () => {
  const all: LinkProblem[] = [
    "inviteNotFound",
    "inviteExpired",
    "tokenRejected",
    "needLogin",
    "notMine",
  ];

  it("모든 문제에 제목과 이유가 있다", () => {
    for (const problem of all) {
      const view = linkProblemView(problem);
      expect(view.title).not.toBe("");
      expect(view.reasons.length).toBeGreaterThan(0);
    }
  });

  it("로그인 버튼은 로그인이 필요할 때만 보인다", () => {
    expect(all.filter((p) => linkProblemView(p).login)).toEqual(["needLogin"]);
  });

  it("다시 시도는 토큰 거절에만 둔다. 서버가 잠깐 아팠을 수 있다", () => {
    expect(all.filter((p) => linkProblemView(p).retry)).toEqual([
      "tokenRejected",
    ]);
  });

  it("로그인한 사람에게는 내 여행으로 가기를 보인다", () => {
    expect(linkProblemView("notMine").home).toBe("내 여행으로 가기");
    expect(linkProblemView("inviteExpired").home).toBe("처음 화면으로");
  });

  it("만료된 초대는 만료 이유만 보인다", () => {
    expect(linkProblemView("inviteExpired").reasons.map((r) => r.icon)).toEqual(
      ["expired"],
    );
  });
});
