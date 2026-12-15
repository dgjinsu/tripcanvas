import { SignJWT } from "jose";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  canOpenDocument,
  pageDocumentName,
  type Participant,
  TOKEN_ISSUER,
  tripDocumentName,
  verifyParticipantToken,
} from "./token.js";

const SECRET = new TextEncoder().encode("test-secret-0123456789abcdef-0123");
const OTHER_SECRET = new TextEncoder().encode(
  "other-secret-0123456789abcdef-012",
);

interface TokenOptions {
  secret?: Uint8Array;
  issuer?: string;
  /** 지금부터 몇 초 뒤에 만료되는가. 음수면 이미 만료됐다. */
  expiresInSeconds?: number | null;
  claims?: Record<string, unknown>;
  subject?: string | null;
}

function sign({
  secret = SECRET,
  issuer = TOKEN_ISSUER,
  expiresInSeconds = 3600,
  claims = {},
  subject = randomUUID(),
}: TokenOptions = {}): Promise<string> {
  const jwt = new SignJWT({ trip: randomUUID(), role: "EDIT", ...claims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(issuer)
    .setIssuedAt();
  if (subject !== null) jwt.setSubject(subject);
  if (expiresInSeconds !== null) {
    jwt.setExpirationTime(Math.floor(Date.now() / 1000) + expiresInSeconds);
  }
  return jwt.sign(secret);
}

describe("verifyParticipantToken", () => {
  it("올바른 토큰에서 참여자 id, 여행 id, 권한을 꺼낸다", async () => {
    const participantId = randomUUID();
    const tripId = randomUUID();
    const token = await sign({
      subject: participantId,
      claims: { trip: tripId, role: "VIEW" },
    });

    await expect(verifyParticipantToken(token, SECRET)).resolves.toEqual({
      participantId,
      tripId,
      role: "VIEW",
    });
  });

  it("다른 키로 서명한 토큰을 거절한다", async () => {
    const token = await sign({ secret: OTHER_SECRET });
    await expect(verifyParticipantToken(token, SECRET)).rejects.toThrow();
  });

  it("만료된 토큰을 거절한다", async () => {
    const token = await sign({ expiresInSeconds: -60 });
    await expect(verifyParticipantToken(token, SECRET)).rejects.toThrow();
  });

  it("exp가 없는 토큰을 거절한다", async () => {
    const token = await sign({ expiresInSeconds: null });
    await expect(verifyParticipantToken(token, SECRET)).rejects.toThrow();
  });

  it("iss가 다른 토큰을 거절한다", async () => {
    const token = await sign({ issuer: "someone-else" });
    await expect(verifyParticipantToken(token, SECRET)).rejects.toThrow();
  });

  it("HS256이 아닌 알고리즘을 거절한다", async () => {
    const token = await new SignJWT({ trip: randomUUID(), role: "EDIT" })
      .setProtectedHeader({ alg: "HS512" })
      .setIssuer(TOKEN_ISSUER)
      .setSubject(randomUUID())
      .setExpirationTime("1h")
      .sign(SECRET);
    await expect(verifyParticipantToken(token, SECRET)).rejects.toThrow();
  });

  it("서명이 없는 토큰(alg none)을 거절한다", async () => {
    const encode = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = `${encode({ alg: "none" })}.${encode({
      iss: TOKEN_ISSUER,
      sub: randomUUID(),
      trip: randomUUID(),
      role: "EDIT",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })}.`;
    await expect(verifyParticipantToken(token, SECRET)).rejects.toThrow();
  });

  it("내용의 모양이 틀리면 거절한다", async () => {
    const cases: TokenOptions[] = [
      { subject: null },
      { subject: "not-a-uuid" },
      { claims: { trip: undefined } },
      { claims: { trip: "not-a-uuid" } },
      { claims: { trip: 42 } },
      { claims: { role: "ADMIN" } },
      { claims: { role: undefined } },
    ];
    for (const options of cases) {
      const token = await sign(options);
      await expect(
        verifyParticipantToken(token, SECRET),
        JSON.stringify(options),
      ).rejects.toThrow();
    }
  });

  it("토큰이 비었거나 JWT가 아니면 거절한다", async () => {
    await expect(verifyParticipantToken("", SECRET)).rejects.toThrow();
    await expect(verifyParticipantToken("abc", SECRET)).rejects.toThrow();
  });
});

describe("canOpenDocument", () => {
  const participant: Participant = {
    participantId: randomUUID(),
    tripId: randomUUID(),
    role: "EDIT",
  };
  const pinId = randomUUID();

  it("토큰의 여행 문서와 그 여행의 핀 페이지를 열 수 있다", () => {
    expect(
      canOpenDocument(tripDocumentName(participant.tripId), participant),
    ).toBe(true);
    expect(
      canOpenDocument(pageDocumentName(participant.tripId, pinId), participant),
    ).toBe(true);
  });

  it("다른 여행의 문서와 페이지는 열 수 없다", () => {
    const otherTrip = randomUUID();
    expect(canOpenDocument(tripDocumentName(otherTrip), participant)).toBe(
      false,
    );
    expect(
      canOpenDocument(pageDocumentName(otherTrip, pinId), participant),
    ).toBe(false);
  });

  it("핀 id가 소문자 UUID가 아닌 페이지는 열 수 없다", () => {
    const { tripId } = participant;
    for (const name of [
      `page:${pinId}`,
      pageDocumentName(tripId, ""),
      pageDocumentName(tripId, "not-a-uuid"),
      pageDocumentName(tripId, pinId.toUpperCase()),
      pageDocumentName(tripId, `${pinId}:x`),
      `${pageDocumentName(tripId, pinId)} `,
      `page:${tripId.toUpperCase()}:${pinId}`,
    ]) {
      expect(canOpenDocument(name, participant), name).toBe(false);
    }
  });

  it("알 수 없는 이름은 열 수 없다", () => {
    const { tripId } = participant;
    for (const name of [tripId, `trip:${tripId}:x`, "", `note:${tripId}`]) {
      expect(canOpenDocument(name, participant), name).toBe(false);
    }
  });
});
