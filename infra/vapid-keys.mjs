#!/usr/bin/env node
// 웹 푸시의 VAPID 키 한 쌍을 만든다(결정 0092).
// 나온 두 줄을 서버의 .env에 붙여 넣는다. 비밀 키는 저장소에 올리지 않는다.
// 쓰는 법: node infra/vapid-keys.mjs
//
// 공개 키는 P-256 점(0x04 || X || Y, 65바이트), 비밀 키는 스칼라 d(32바이트)다. 둘 다 base64url이다.
// web-push 같은 도구가 만드는 모양과 같다.
import { generateKeyPairSync } from "node:crypto";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const jwk = privateKey.export({ format: "jwk" });
const point = Buffer.concat([
  Buffer.from([0x04]),
  Buffer.from(jwk.x, "base64url"),
  Buffer.from(jwk.y, "base64url"),
]);
if (point.length !== 65) {
  throw new Error("공개 키의 길이가 65바이트가 아니다");
}

console.log(`VAPID_PUBLIC_KEY=${point.toString("base64url")}`);
console.log(`VAPID_PRIVATE_KEY=${jwk.d}`);
