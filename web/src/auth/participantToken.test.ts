import { describe, expect, it } from "vitest";
import { makeToken } from "../test/helpers";
import {
  decodeParticipantToken,
  EXPIRY_MARGIN_MS,
  isUsableFor,
} from "./participantToken";

describe("decodeParticipantToken", () => {
  it("참여자 id, 여행 id, 권한, 만료를 읽는다", () => {
    const token = makeToken({
      sub: "p-1",
      trip: "t-1",
      role: "VIEW",
      exp: 2_000_000_000,
    });
    expect(decodeParticipantToken(token)).toEqual({
      participantId: "p-1",
      tripId: "t-1",
      role: "VIEW",
      expiresAt: 2_000_000_000,
    });
  });

  it("한글이 들어간 내용도 읽는다", () => {
    const token = makeToken({ sub: "참여자" });
    expect(decodeParticipantToken(token)?.participantId).toBe("참여자");
  });

  it("발급자가 tripcanvas가 아니면 읽지 않는다", () => {
    expect(decodeParticipantToken(makeToken({ iss: "other" }))).toBeNull();
  });

  it("모양이 틀리면 null이다", () => {
    expect(decodeParticipantToken("")).toBeNull();
    expect(decodeParticipantToken("a.b")).toBeNull();
    expect(decodeParticipantToken("a.!!!.c")).toBeNull();
    expect(decodeParticipantToken(`a.${btoa("[]")}.c`)).toBeNull();
  });

  it("권한이 EDIT, VIEW가 아니면 null이다", () => {
    const token = makeToken({ role: "ADMIN" as "EDIT" });
    expect(decodeParticipantToken(token)).toBeNull();
  });
});

describe("isUsableFor", () => {
  const now = 1_800_000_000_000;
  const claims = {
    participantId: "p-1",
    tripId: "t-1",
    role: "EDIT" as const,
    expiresAt: now / 1000 + 3600,
  };

  it("같은 여행이고 만료 전이면 쓴다", () => {
    expect(isUsableFor(claims, "t-1", now)).toBe(true);
  });

  it("다른 여행의 토큰은 쓰지 않는다", () => {
    expect(isUsableFor(claims, "t-2", now)).toBe(false);
  });

  it("만료됐거나 곧 만료되면 쓰지 않는다", () => {
    expect(isUsableFor(claims, "t-1", claims.expiresAt * 1000)).toBe(false);
    expect(
      isUsableFor(claims, "t-1", claims.expiresAt * 1000 - EXPIRY_MARGIN_MS),
    ).toBe(false);
    expect(
      isUsableFor(
        claims,
        "t-1",
        claims.expiresAt * 1000 - EXPIRY_MARGIN_MS - 1,
      ),
    ).toBe(true);
  });
});
