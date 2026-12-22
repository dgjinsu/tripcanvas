import type * as Y from "yjs";
import { isWon } from "./money";
import { compareText } from "./route";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 정산대로 보낸 돈(결정 0100). 쓴 돈과 따로 센다. 정산 계산에만 들어가고 쓴 돈의 합과 몫에는 들어가지 않는다.
//
// - 키: `{보낸 참여자 id}:{받은 참여자 id}:{차례}`. 차례는 같은 두 사람 사이의 가장 큰 차례 + 1이다.
//   같은 정산 줄을 두 사람이 동시에 누르면 같은 키를 써서 한 기록만 남는다. UUID로 지으면 둘이 되어 정산이 뒤집힌다.
// - 값: `{ won, by, at }` 한 값. 받은 사람이 받았다고 하면 `received`(시각)가 붙는다.
//
// 고치기 함수는 없다. 고치기와 지우기가 겹치면 지운 기록이 되살아난다. 틀렸으면 지우고 다시 적는다.
// 받았다는 확인도 같은 까닭으로 되돌리기에 담지 않는다. 확인을 되돌리면 확인 전 값을 다시 써서, 그사이 남이 지운 기록이 되살아난다.

/** 이만큼 있으면 더 적지 않는다. 동시에 적어 넘은 것은 모두 읽는다 */
export const PAYMENTS_MAX = 200;

/** 차례. 0으로 시작하지 않는 정수다. 안전한 정수 안에서만 읽는다 */
const SEQ = /^[1-9]\d{0,14}$/;

/** 받았다는 확인을 쓰는 출처. 되돌리기에 담기지 않는다 */
const RECEIVED_ORIGIN = Symbol("tripcanvas.paymentReceived");

export interface Payment {
  /** 문서의 키 */
  id: string;
  /** 보낸 참여자 id */
  from: string;
  /** 받은 참여자 id */
  to: string;
  /** 원. 1부터 1억까지의 정수다 */
  won: number;
  /** 적은 참여자 id */
  by: string;
  /** 적은 시각(밀리초). 적은 기기의 시계다 */
  at: number;
  /** 받은 사람이 받았다고 한 시각. 확인 전이면 null이다 */
  received: number | null;
}

export interface PaymentInput {
  from: string;
  to: string;
  won: number;
}

/** 적는 함수가 받는 맥락이다. `now`는 테스트에서 바꿔 끼운다 */
export interface PaymentContext {
  origin: WriteOrigin;
  /** 적는 사람 */
  participantId: string;
  now?: () => number;
}

/** 받았다는 확인의 맥락. 출처는 받지 않는다 */
export type ReceiveContext = Omit<PaymentContext, "origin">;

/** 키에 넣을 수 있는 참여자 id. 구분자 `:`가 들어 있으면 키를 나눌 수 없다 */
function isKeyPerson(value: unknown): value is string {
  return typeof value === "string" && value !== "" && !value.includes(":");
}

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function paymentKey(from: string, to: string, seq: number): string {
  return `${from}:${to}:${seq}`;
}

function parseKey(
  key: string,
): { from: string; to: string; seq: number } | null {
  const parts = key.split(":");
  if (parts.length !== 3) {
    return null;
  }
  const [from, to, seq] = parts as [string, string, string];
  if (from === "" || to === "" || from === to || !SEQ.test(seq)) {
    return null;
  }
  return { from, to, seq: Number(seq) };
}

function readOne(id: string, value: unknown): Payment | null {
  const key = parseKey(id);
  if (key === null || typeof value !== "object" || value === null) {
    return null;
  }
  const { won, by, at, received } = value as Record<string, unknown>;
  if (!isWon(won) || typeof by !== "string" || by === "" || !isTime(at)) {
    return null;
  }
  return {
    id,
    from: key.from,
    to: key.to,
    won,
    by,
    at,
    // 확인 시각만 틀리면 기록은 맞다. 확인 전으로 읽는다.
    received: isTime(received) ? received : null,
  };
}

/** 보낸 돈의 목록. 적은 순서다. 시각이 같으면 키 순서다 */
export function readPayments(doc: Y.Doc): Payment[] {
  const list: Payment[] = [];
  for (const [id, value] of tripMaps(doc).payments) {
    const payment = readOne(id, value);
    if (payment !== null) {
      list.push(payment);
    }
  }
  return list.sort((a, b) => a.at - b.at || compareText(a.id, b.id));
}

/**
 * 다음 차례. 같은 두 사람 사이의 키 가운데 가장 큰 차례 + 1이다.
 * 값을 읽을 수 없는 키도 센다. 그 차례를 다시 쓰면 그 키의 값을 덮는다.
 */
function nextSeq(doc: Y.Doc, from: string, to: string): number {
  let max = 0;
  for (const id of tripMaps(doc).payments.keys()) {
    const key = parseKey(id);
    if (key !== null && key.from === from && key.to === to) {
      max = Math.max(max, key.seq);
    }
  }
  return max + 1;
}

/**
 * 보낸 돈을 적고 키를 돌려준다. 받은 사람이 적으면 받았다고 한 것으로 쓴다.
 * 이미 `PAYMENTS_MAX`개거나 다음 차례가 차례 규칙을 넘으면 쓰지 않고 null이다.
 * 틀린 입력은 던진다. 화면이 정산 줄의 값만 넘긴다
 */
export function recordPayment(
  doc: Y.Doc,
  { from, to, won }: PaymentInput,
  ctx: PaymentContext,
): string | null {
  if (!isKeyPerson(from) || !isKeyPerson(to) || from === to) {
    throw new RangeError("from, to: 서로 다른 참여자 id여야 한다");
  }
  if (!isWon(won)) {
    throw new RangeError("won: 1원부터 1억 원까지의 정수여야 한다");
  }
  if (ctx.participantId === "") {
    throw new RangeError("participantId: 비었다");
  }
  if (readPayments(doc).length >= PAYMENTS_MAX) {
    return null;
  }
  const seq = nextSeq(doc, from, to);
  // 읽지 못하는 키에 쓰면 적었다고 알려도 정산이 그대로다.
  if (!SEQ.test(String(seq))) {
    return null;
  }
  const at = (ctx.now ?? Date.now)();
  const id = paymentKey(from, to, seq);
  doc.transact(() => {
    tripMaps(doc).payments.set(id, {
      won,
      by: ctx.participantId,
      at,
      ...(ctx.participantId === to ? { received: at } : {}),
    });
  }, ctx.origin);
  return id;
}

/**
 * 받은 사람이 받았다고 한다. 값을 통째로 다시 쓴다. 되돌리기에 담지 않는다.
 * 없는 기록, 받은 사람이 아닌 사람, 이미 확인한 기록이면 쓰지 않고 false다
 */
export function confirmPayment(
  doc: Y.Doc,
  id: string,
  ctx: ReceiveContext,
): boolean {
  const payment = readOne(id, tripMaps(doc).payments.get(id));
  if (
    payment === null ||
    payment.to !== ctx.participantId ||
    payment.received !== null
  ) {
    return false;
  }
  const { won, by, at } = payment;
  doc.transact(() => {
    tripMaps(doc).payments.set(id, {
      won,
      by,
      at,
      received: (ctx.now ?? Date.now)(),
    });
  }, RECEIVED_ORIGIN);
  return true;
}

/** 기록을 지운다. 읽을 수 있는 기록이 없으면 아무것도 쓰지 않고 false다 */
export function deletePayment(
  doc: Y.Doc,
  id: string,
  origin: WriteOrigin,
): boolean {
  const map = tripMaps(doc).payments;
  if (readOne(id, map.get(id)) === null) {
    return false;
  }
  doc.transact(() => map.delete(id), origin);
  return true;
}

/** 보낸 돈이 바뀌면 부른다. 끄는 함수를 돌려준다 */
export function observePayments(doc: Y.Doc, listener: () => void): () => void {
  const map = tripMaps(doc).payments;
  const handler = () => listener();
  map.observe(handler);
  return () => map.unobserve(handler);
}
