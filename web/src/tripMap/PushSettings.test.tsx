// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PushDevice, PushPrefs } from "../api/endpoints";
import { MemoryStorage } from "../test/helpers";
import {
  pushPrefsKey,
  type BrowserFacts,
  type Permission,
  type PushBrowser,
  type SubscriptionLike,
} from "../push/pushDevice";
import { PushSettings } from "./PushSettings";
import type { PushApi } from "./tripServices";

const KEY =
  "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";

const chrome: BrowserFacts = {
  userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/131.0",
  platform: "Win32",
  maxTouchPoints: 0,
  standalone: false,
  serviceWorker: true,
  pushManager: true,
  notification: true,
  production: true,
};

afterEach(cleanup);

interface SetupOptions {
  permission?: Permission;
  answer?: Permission;
  key?: string | null;
  facts?: BrowserFacts;
  storage?: MemoryStorage;
}

function setup({
  permission = "default",
  answer = "granted",
  key = KEY,
  facts = chrome,
  storage = new MemoryStorage(),
}: SetupOptions = {}) {
  let granted = permission;
  const sub: SubscriptionLike = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    toJSON: () => ({ keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: () => Promise.resolve(true),
  };
  const browser: PushBrowser = {
    permission: () => granted,
    requestPermission: vi.fn(() => {
      granted = answer;
      return Promise.resolve(answer);
    }),
    pushManager: () =>
      Promise.resolve({
        getSubscription: () => Promise.resolve(sub),
        subscribe: () => Promise.resolve(sub),
      }),
  };
  const saved: { device: PushDevice; prefs: PushPrefs }[] = [];
  let held: Promise<void> | null = null;
  /** 다음 적기를 붙잡는다. 돌려준 함수를 부르면 그 적기가 실패한다 */
  const holdSave = () => {
    let fail = () => undefined as void;
    held = new Promise<void>((_, reject) => {
      fail = () => reject(new Error("서버 꺼짐"));
    });
    return fail;
  };
  const api: PushApi = {
    key: () => Promise.resolve(key),
    save: (device, prefs) => {
      saved.push({ device, prefs });
      const answer = held ?? Promise.resolve();
      held = null;
      return answer;
    },
    notify: () => Promise.resolve(),
  };
  render(
    <PushSettings
      tripId="t-1"
      api={api}
      openStorage={() => storage}
      browser={browser}
      facts={facts}
    />,
  );
  return { browser, saved, storage, holdSave };
}

describe("이 기기 알림", () => {
  it("알림 받기를 누르면 권한을 묻고 켠다. 두 종류를 따로 끄고, 둘 다 끄면 꺼진다", async () => {
    const t = setup();
    expect(t.browser.requestPermission).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "알림 받기" }));

    expect(t.browser.requestPermission).toHaveBeenCalledOnce();
    const mentions = await screen.findByRole("checkbox", {
      name: "나를 불렀을 때",
    });
    const comments = screen.getByRole("checkbox", {
      name: "내가 넣거나 댓글을 쓴 장소에 새 댓글이 올 때",
    });
    expect(t.saved.at(-1)?.prefs).toEqual({ mentions: true, comments: true });
    expect(t.storage.getItem(pushPrefsKey("t-1"))).not.toBeNull();

    await userEvent.click(comments);
    await vi.waitFor(() =>
      expect(t.saved.at(-1)?.prefs).toEqual({
        mentions: true,
        comments: false,
      }),
    );

    await userEvent.click(mentions);
    expect(
      await screen.findByRole("button", { name: "알림 받기" }),
    ).toBeTruthy();
    expect(t.saved.at(-1)).toEqual({
      device: {
        endpoint: "https://fcm.googleapis.com/fcm/send/abc",
        keys: null,
      },
      prefs: { mentions: false, comments: false },
    });
    expect(t.storage.getItem(pushPrefsKey("t-1"))).toBeNull();
  });

  it("종류를 바꾸면 바로 보이고, 서버에 적지 못하면 되돌리고 알린다", async () => {
    const t = setup();
    await userEvent.click(screen.getByRole("button", { name: "알림 받기" }));
    const comments = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: "내가 넣거나 댓글을 쓴 장소에 새 댓글이 올 때",
    });

    const fail = t.holdSave();
    await userEvent.click(comments);
    await vi.waitFor(() =>
      expect(t.saved.at(-1)?.prefs).toEqual({
        mentions: true,
        comments: false,
      }),
    );
    expect(comments.checked).toBe(false);
    expect(comments.disabled).toBe(true);

    fail();
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "알림 설정을 바꾸지 못했어요. 다시 해 주세요.",
    );
    expect(comments.checked).toBe(true);
    expect(comments.disabled).toBe(false);
  });

  it("이 기기에서 켜 두었으면 켠 채로 보인다", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      pushPrefsKey("t-1"),
      JSON.stringify({ mentions: true, comments: false }),
    );
    setup({ permission: "granted", storage });

    expect(
      screen.getByRole<HTMLInputElement>("checkbox", { name: "나를 불렀을 때" })
        .checked,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", {
        name: "내가 넣거나 댓글을 쓴 장소에 새 댓글이 올 때",
      }).checked,
    ).toBe(false);
  });

  it("거절하거나 막혀 있으면 브라우저 설정을 알린다", async () => {
    setup({ answer: "denied" });

    await userEvent.click(screen.getByRole("button", { name: "알림 받기" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "브라우저 설정에서 허용한 뒤",
    );
  });

  it("서버에 키가 없으면 지금은 보낼 수 없다고 알린다", async () => {
    setup({ permission: "granted", key: null });

    await userEvent.click(screen.getByRole("button", { name: "알림 받기" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "지금은 서버가 알림을 보낼 수 없어요.",
    );
  });

  it("아이폰 사파리 탭이면 홈 화면에 추가하라고 알린다. 단추가 없다", () => {
    setup({
      facts: {
        ...chrome,
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)",
        platform: "iPhone",
        maxTouchPoints: 5,
        pushManager: false,
      },
    });

    expect(screen.getByText(/홈 화면에 추가한 앱에서만/)).toBeTruthy();
    expect(screen.getByText(/iOS 16.4 이상/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "알림 받기" })).toBeNull();
  });
});
