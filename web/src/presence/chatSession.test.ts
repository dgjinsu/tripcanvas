import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHAT_EMPTY_MS,
  CHAT_IDLE_MS,
  createChatSession,
  type ChatSession,
} from "./chatSession";

describe("내 커서 채팅", () => {
  let said: (string | null)[];
  let session: ChatSession;

  beforeEach(() => {
    vi.useFakeTimers();
    said = [];
    session = createChatSession({ say: (text) => said.push(text) });
  });
  afterEach(() => {
    session.cancel();
    vi.useRealTimers();
  });

  it("치는 대로 보낸다. 화면에는 친 그대로, 남에게는 다듬어 보낸다", () => {
    session.open();
    session.type("ㅇ");
    session.type("안녕 ");
    expect(said.slice(-2)).toEqual(["ㅇ", "안녕"]);
    expect(session.getSnapshot()).toEqual({ open: true, text: "안녕 " });
  });

  it("5초 동안 치지 않으면 글이 사라지고, 빈 입력칸은 10초 뒤에 닫힌다", () => {
    session.open();
    session.type("안녕");
    vi.advanceTimersByTime(CHAT_IDLE_MS - 1);
    session.type("안녕하");
    vi.advanceTimersByTime(CHAT_IDLE_MS - 1);
    expect(said.at(-1)).toBe("안녕하");
    vi.advanceTimersByTime(1);
    expect(said.at(-1)).toBeNull();
    expect(session.getSnapshot()).toEqual({ open: true, text: "" });
    vi.advanceTimersByTime(CHAT_EMPTY_MS);
    expect(session.getSnapshot().open).toBe(false);
  });

  it("마치면 입력칸만 닫고, 글은 마지막으로 친 때부터 5초까지 남는다", () => {
    session.open();
    session.type("안녕");
    vi.advanceTimersByTime(2000);
    session.finish();
    expect(session.getSnapshot()).toEqual({ open: false, text: "안녕" });
    expect(said.at(-1)).toBe("안녕");
    vi.advanceTimersByTime(CHAT_IDLE_MS - 2000);
    expect(said.at(-1)).toBeNull();
    expect(session.getSnapshot()).toEqual({ open: false, text: "" });
  });

  it("빈 채로 마치면 바로 닫는다", () => {
    session.open();
    session.type("  ");
    session.finish();
    expect(session.getSnapshot()).toEqual({ open: false, text: "" });
  });

  it("취소하면 글을 바로 지운다. 닫힌 뒤에 늦게 온 글은 보내지 않는다", () => {
    session.open();
    session.type("안녕");
    session.cancel();
    expect(said.at(-1)).toBeNull();
    const count = said.length;
    session.type("안녕하");
    vi.advanceTimersByTime(60_000);
    expect(said).toHaveLength(count);
    expect(session.getSnapshot()).toEqual({ open: false, text: "" });
  });

  it("남은 글이 있을 때 다시 열면 새로 시작한다. 앞의 시간은 세지 않는다", () => {
    session.open();
    session.type("앞의 글");
    session.finish();
    vi.advanceTimersByTime(CHAT_IDLE_MS - 100);
    session.open();
    expect(said.at(-1)).toBeNull();
    session.type("새 글");
    vi.advanceTimersByTime(CHAT_IDLE_MS - 1);
    expect(session.getSnapshot()).toEqual({ open: true, text: "새 글" });
  });

  it("열려 있을 때 또 열어도 치던 글을 지킨다", () => {
    session.open();
    session.type("안녕");
    session.open();
    expect(session.getSnapshot().text).toBe("안녕");
  });
});
