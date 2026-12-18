import { describe, expect, it } from "vitest";
import type { ConnectionState } from "../realtime/tripConnection";
import { connectionNotice } from "./connectionNotice";

const base: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};

describe("connectionNotice", () => {
  it("이어져 있거나 잇는 중이면 딱지만 보여 준다", () => {
    expect(connectionNotice({ ...base, status: "connecting" }, true)).toEqual({
      kind: "badge",
      text: "연결하는 중이에요",
      tone: "",
    });
    expect(connectionNotice({ ...base, status: "connected" }, true)).toEqual({
      kind: "badge",
      text: "여행 문서를 맞추는 중이에요",
      tone: "",
    });
    expect(connectionNotice(base, false)).toEqual({
      kind: "badge",
      text: "실시간으로 연결됐어요",
      tone: "ok",
    });
  });

  it("끊기면 알림 띠를 띄우고 기기에 남은 내용을 알린다", () => {
    expect(connectionNotice({ ...base, status: "disconnected" }, true)).toEqual(
      {
        kind: "banner",
        tone: "warn",
        title: "연결이 끊겼어요 · 다시 연결하는 중이에요",
        detail: "쓰던 내용은 이 기기에 남아 있어요. 다시 연결되면 합쳐져요.",
        canReconnect: true,
      },
    );
  });

  it("서버가 문서를 열지 못해도 토큰은 그대로 두고 다시 시도한다고 알린다", () => {
    const notice = connectionNotice({ ...base, status: "unavailable" }, true);
    expect(notice).toMatchObject({
      kind: "banner",
      tone: "warn",
      title: "서버가 여행 문서를 열지 못했어요 · 다시 시도하는 중이에요",
      canReconnect: true,
    });
  });

  it("기기 저장본을 못 열었으면 남아 있다고 말하지 않는다", () => {
    const notice = connectionNotice(
      { ...base, status: "disconnected", localLoaded: false },
      true,
    );
    expect(notice).toMatchObject({
      detail:
        "이 기기에 저장하지 못하고 있어요. 다시 연결될 때까지 창을 닫지 말아 주세요.",
    });
  });

  it("보기 권한이면 기기에 저장하지 않는다고 알린다", () => {
    const notice = connectionNotice(
      { ...base, status: "disconnected", localLoaded: false },
      false,
    );
    expect(notice).toMatchObject({
      detail:
        "보기 전용이라 이 기기에 저장하지 않아요. 다시 연결되면 최신 내용을 보여 줘요.",
    });
  });

  it("토큰이 거절되면 지금 연결 버튼을 두지 않는다", () => {
    expect(connectionNotice({ ...base, status: "rejected" }, true)).toEqual({
      kind: "banner",
      tone: "danger",
      title: "실시간 서버가 연결을 거절했어요",
      detail: "입장 정보를 다시 확인하는 중이에요.",
      canReconnect: false,
    });
  });

  it("저장본으로 열었으면 처음 잇는 중에도 인터넷이 없다는 띠를 띄운다 (결정 0077)", () => {
    expect(
      connectionNotice({ ...base, status: "connecting" }, true, true),
    ).toEqual({
      kind: "banner",
      tone: "warn",
      title: "인터넷이 없어 이 기기에 저장된 내용을 보여 줘요",
      detail: "고친 것은 이 기기에 남고, 인터넷이 돌아오면 합쳐져요.",
      canReconnect: true,
    });
    expect(
      connectionNotice({ ...base, status: "disconnected" }, false, true),
    ).toMatchObject({
      kind: "banner",
      detail:
        "보기 전용 여행은 장소를 이 기기에 저장하지 않아요. 인터넷이 돌아오면 보여 줘요.",
    });
    // 실시간 서버와 맞췄거나 토큰을 거절했으면 여느 때처럼 알린다.
    expect(connectionNotice(base, true, true)).toMatchObject({
      kind: "badge",
    });
    expect(
      connectionNotice({ ...base, status: "rejected" }, true, true),
    ).toMatchObject({ title: "실시간 서버가 연결을 거절했어요" });
  });
});
