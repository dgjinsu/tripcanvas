import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import { createDroppedPin, deletePin, renamePin } from "../src/collab/pins";
import { moveStop } from "../src/collab/route";
import { readPinVoters, unvote, vote } from "../src/collab/votes";
import { BOT_COUNT, PORTS } from "./settings";
import {
  DAY_COUNT,
  fillTrip,
  seededRandom,
  type FilledPins,
  type Member,
  type PerfTrip,
} from "./trip";

// 화면 없이 실시간 서버에 붙는 가짜 참여자. 화면과 같은 접속 상태 필드와 같은 쓰기 함수를 쓴다.

/** 커서를 보내는 간격. 화면의 제한(초당 20번)과 같다 */
const CURSOR_MS = 50;
/** 아홉이 합쳐 이 간격마다 하나를 고친다 */
const EDIT_MS = 600;

interface Bot {
  member: Member;
  doc: Y.Doc;
  provider: HocuspocusProvider;
}

export interface Crowd {
  pins: FilledPins;
  /** 커서 보내기를 켜고 끈다 */
  setCursors(on: boolean): void;
  /** 핀, 표, 순서 바꾸기를 켜고 끈다 */
  setEdits(on: boolean): void;
  /** 한 명이 직접 핀을 끈다. 접속 상태로만 보낸다 */
  setDragging(on: boolean): void;
  /** 핀 이름을 바꾸고 쓴 시각을 돌려준다 */
  rename(pinId: string, name: string): number;
  /** 핀 하나의 표를 하나 바꾼다 */
  toggleVote(pinId: string): void;
  leave(): void;
}

export async function startCrowd(trip: PerfTrip): Promise<Crowd> {
  // 첫 참여자는 화면을 재는 사람이다.
  const others = trip.members.slice(1);
  const bots = await Promise.all(
    Array.from({ length: BOT_COUNT }, (_, i) =>
      connectBot(trip, others[i % others.length]!),
    ),
  );
  const origin = {};
  const first = bots[0]!;
  const pins = fillTrip(first.doc, trip.members, origin);
  await waitFor(
    () =>
      !first.provider.hasUnsyncedChanges &&
      bots.every((bot) => bot.doc.getMap("pins").size >= 300),
  );

  const random = seededRandom(99);
  const pick = <T>(items: readonly T[]) =>
    items[Math.floor(random() * items.length)]!;

  const started = Date.now();
  const positionOf = (index: number) => {
    const angle = (Date.now() - started) / 1500 + index;
    return {
      lat: 35.12 + (index % 3) * 0.025 + Math.sin(angle) * 0.02,
      lng: 129.02 + (index % 4) * 0.04 + Math.cos(angle * 1.3) * 0.03,
    };
  };

  let cursors = false;
  let edits = false;
  let dragging = false;
  let round = 0;
  const mine: { bot: Bot; id: string }[] = [];

  const cursorTimer = setInterval(() => {
    bots.forEach(({ provider }, index) => {
      const awareness = provider.awareness!;
      const state = awareness.getLocalState() ?? {};
      const isDragger = dragging && index === 0;
      if (!cursors && !isDragger) {
        return;
      }
      const at = positionOf(index);
      awareness.setLocalState({
        ...state,
        ...(cursors ? { cursor: { ...at, t: Date.now() } } : {}),
        ...(isDragger ? { drag: { pinId: pins.dropped[3]!, ...at } } : {}),
      });
    });
  }, CURSOR_MS);

  const editTimer = setInterval(() => {
    if (!edits) {
      return;
    }
    round += 1;
    const bot = bots[round % bots.length]!;
    const { doc, member } = bot;
    switch (round % 6) {
      case 0:
      case 1:
      case 2:
        toggle(bot, pick(pins.candidates));
        break;
      case 3:
        renamePin(doc, pick(pins.dropped), `고친 이름 ${round}`, origin);
        break;
      case 4: {
        moveStop(
          doc,
          pick(pins.stops),
          (round % DAY_COUNT) + 1,
          pick(pins.stops),
          null,
          origin,
        );
        break;
      }
      default: {
        // 만든 핀은 다음 차례에 지운다. 핀 수를 300개로 지킨다.
        const old = mine.pop();
        if (old) {
          deletePin(old.bot.doc, old.id, {
            participantId: old.bot.member.id,
            origin,
          });
        } else {
          const id = createDroppedPin(
            doc,
            { position: positionOf(round), name: `새로 찍은 곳 ${round}` },
            { participantId: member.id, origin },
          );
          mine.push({ bot, id });
        }
      }
    }
  }, EDIT_MS);

  function toggle({ doc, member }: Bot, pinId: string) {
    const voted = readPinVoters(doc, pinId).some(
      (voter) => voter.participantId === member.id,
    );
    (voted ? unvote : vote)(doc, pinId, member.id, origin);
  }

  return {
    pins,
    setCursors(on) {
      cursors = on;
    },
    setEdits(on) {
      edits = on;
    },
    setDragging(on) {
      dragging = on;
      if (!on) {
        first.provider.awareness?.setLocalStateField("drag", null);
      }
    },
    rename(pinId, name) {
      const at = Date.now();
      renamePin(first.doc, pinId, name, origin);
      return at;
    },
    toggleVote(pinId) {
      toggle(first, pinId);
    },
    leave() {
      clearInterval(cursorTimer);
      clearInterval(editTimer);
      for (const { provider, doc } of bots) {
        provider.destroy();
        doc.destroy();
      }
    },
  };
}

async function connectBot(trip: PerfTrip, member: Member): Promise<Bot> {
  const doc = new Y.Doc();
  const provider = new HocuspocusProvider({
    url: `ws://127.0.0.1:${PORTS.realtime}/realtime`,
    name: `trip:${trip.id}`,
    token: member.token,
    document: doc,
  });
  await waitFor(() => provider.isSynced);
  provider.awareness?.setLocalState({
    participant: {
      id: member.id,
      nickname: member.nickname,
      color: member.color,
    },
    cursor: null,
    selection: null,
    drag: null,
  });
  return { member, doc, provider };
}

async function waitFor(ready: () => boolean): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!ready()) {
    if (Date.now() > deadline) {
      throw new Error("가짜 참여자가 15초 안에 문서를 맞추지 못했다");
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
