// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InviteCodes, Participant } from "../api/endpoints";
import type { KakaoSdk, KakaoTextMessage } from "../invite/kakaoShare";
import { InviteDialog } from "./InviteDialog";
import { MOBILE_QUERY } from "./mobileSheet";
import type { OwnerTools } from "./tripManage";

const participants: Participant[] = [
  { id: "p-owner", nickname: "진수", color: "#2563EB", owner: true },
];

const origin = window.location.origin;

function ownerTools(
  invites: InviteCodes = { edit: "e-code", view: "v-code" },
): OwnerTools {
  return {
    invites,
    renewInvite: vi.fn(() => Promise.resolve()),
    closeInvite: vi.fn(() => Promise.resolve()),
    removeParticipant: vi.fn(() => Promise.resolve()),
    deleteTrip: vi.fn(() => Promise.resolve()),
    copyTrip: vi.fn(() => Promise.resolve()),
    setArchived: vi.fn(() => Promise.resolve()),
  };
}

function renderDialog(owner: OwnerTools | null = ownerTools()) {
  render(
    <InviteDialog
      tripTitle="부산 2박 3일"
      participants={participants}
      meId="p-owner"
      onlineIds={new Set(["p-owner"])}
      owner={owner}
      onClose={() => undefined}
    />,
  );
  return screen.getByRole("dialog");
}

/** 떠 있는 카카오 SDK. 보낸 메시지를 모은다 */
function installKakao(fail = false): KakaoTextMessage[] {
  const sent: KakaoTextMessage[] = [];
  const share = {
    sendDefault: (message: KakaoTextMessage) => {
      if (fail) {
        throw new Error("카카오 오류");
      }
      sent.push(message);
    },
  };
  // 진짜 SDK처럼 init을 불러야 Share가 붙는다.
  const sdk: Partial<KakaoSdk> & Pick<KakaoSdk, "init" | "isInitialized"> = {
    init: () => {
      sdk.Share = share;
    },
    isInitialized: () => sdk.Share !== undefined,
  };
  (globalThis as { Kakao?: unknown }).Kakao = sdk;
  vi.stubEnv("VITE_KAKAO_JS_KEY", "test-js-key");
  return sent;
}

function setMobileLayout() {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: query === MOBILE_QUERY,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
}

function setShare(share: ((data: ShareData) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: share,
  });
}

beforeEach(() => {
  vi.stubEnv("VITE_KAKAO_JS_KEY", "");
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete (globalThis as { Kakao?: unknown }).Kakao;
  setShare(undefined);
});

describe("초대 링크 보내기 (결정 0107)", () => {
  it("데스크톱은 편집용 링크의 QR 코드를 보여 주고, 보기용을 고르면 바꾼다", async () => {
    const user = userEvent.setup();
    const dialog = renderDialog();
    const share = within(dialog).getByRole("region", { name: "링크 보내기" });
    const picker = within(share).getByRole("group", { name: "보낼 링크" });
    expect(
      within(picker)
        .getByRole("button", { name: "편집용" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      within(share).getByRole("img", { name: "편집용 링크 QR 코드" }),
    ).toBeTruthy();
    expect(share.textContent).toContain(
      "휴대폰 카메라로 찍으면 편집용 링크가 열려요",
    );
    // 데스크톱에는 공유하기와 QR 펴기가 없다.
    expect(
      within(share).queryByRole("button", { name: /공유하기/ }),
    ).toBeNull();
    expect(within(share).queryByRole("button", { name: /QR 코드/ })).toBeNull();

    await user.click(within(picker).getByRole("button", { name: "보기용" }));
    expect(
      within(share).getByRole("img", { name: "보기용 링크 QR 코드" }),
    ).toBeTruthy();
    expect(share.textContent).toContain(
      "휴대폰 카메라로 찍으면 보기용 링크가 열려요",
    );
  });

  it("키가 없으면 카카오톡 단추가 없고 QR 코드와 복사는 그대로다", () => {
    const dialog = renderDialog();
    expect(
      within(dialog).queryByRole("button", { name: /카카오톡으로 보내기/ }),
    ).toBeNull();
    expect(within(dialog).getByRole("img", { name: /QR 코드/ })).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "편집용 링크 복사" }),
    ).toBeTruthy();
  });

  it("카카오 SDK가 뜨면 고른 링크와 초대 글을 카카오톡으로 보낸다", async () => {
    const user = userEvent.setup();
    const sent = installKakao();
    const dialog = renderDialog();
    await user.click(
      await within(dialog).findByRole("button", {
        name: "편집용 링크를 카카오톡으로 보내기",
      }),
    );
    await user.click(within(dialog).getByRole("button", { name: "보기용" }));
    await user.click(
      within(dialog).getByRole("button", {
        name: "보기용 링크를 카카오톡으로 보내기",
      }),
    );
    expect(sent).toEqual([
      {
        objectType: "text",
        text: "‘부산 2박 3일’에 초대해요.\n장소를 넣고 투표할 수 있어요.\n로그인 없이 닉네임만 정하면 들어와요.",
        link: {
          webUrl: `${origin}/join/e-code`,
          mobileWebUrl: `${origin}/join/e-code`,
        },
        buttonTitle: "여행 열기",
      },
      {
        objectType: "text",
        text: "‘부산 2박 3일’에 초대해요.\n여행을 볼 수 있어요.\n로그인 없이 닉네임만 정하면 들어와요.",
        link: {
          webUrl: `${origin}/join/v-code`,
          mobileWebUrl: `${origin}/join/v-code`,
        },
        buttonTitle: "여행 열기",
      },
    ]);
  });

  it("카카오톡을 열지 못하면 복사하라고 알린다", async () => {
    const user = userEvent.setup();
    installKakao(true);
    const dialog = renderDialog();
    await user.click(
      await within(dialog).findByRole("button", {
        name: /카카오톡으로 보내기/,
      }),
    );
    expect(within(dialog).getByRole("alert").textContent).toBe(
      "카카오톡을 열지 못했어요. 링크를 복사해 보내 주세요.",
    );
  });

  it("편집용이 닫혀 있으면 보기용을 보내고, 둘 다 닫히면 보내기 칸이 없다", () => {
    const dialog = renderDialog(ownerTools({ edit: null, view: "v-code" }));
    const picker = within(dialog).getByRole("group", { name: "보낼 링크" });
    expect(
      within(picker).getByRole<HTMLButtonElement>("button", { name: "편집용" })
        .disabled,
    ).toBe(true);
    expect(
      within(dialog).getByRole("img", { name: "보기용 링크 QR 코드" }),
    ).toBeTruthy();
    cleanup();

    const closed = renderDialog(ownerTools({ edit: null, view: null }));
    expect(
      within(closed).queryByRole("region", { name: "링크 보내기" }),
    ).toBeNull();
  });

  it("만든 사람이 아니면 보내기 칸이 없다", () => {
    const dialog = renderDialog(null);
    expect(
      within(dialog).queryByRole("region", { name: "링크 보내기" }),
    ).toBeNull();
  });

  it("휴대폰은 공유하기를 맨 위에 두고 고른 링크를 넘긴다", async () => {
    const user = userEvent.setup();
    setMobileLayout();
    installKakao();
    const share = vi.fn((data: ShareData) => {
      void data;
      return Promise.resolve();
    });
    setShare(share);
    const dialog = renderDialog();
    const section = within(dialog).getByRole("region", { name: "링크 보내기" });
    await within(section).findByRole("button", { name: /카카오톡/ });
    const actions = within(section)
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? button.textContent);
    expect(actions).toEqual([
      "편집용",
      "보기용",
      "편집용 링크 공유하기",
      "편집용 링크를 카카오톡으로 보내기",
      "QR 코드 보기",
    ]);

    await user.click(
      within(section).getByRole("button", { name: "편집용 링크 공유하기" }),
    );
    expect(share).toHaveBeenCalledWith({
      title: "부산 2박 3일",
      text: "‘부산 2박 3일’에 초대해요.\n장소를 넣고 투표할 수 있어요.\n로그인 없이 닉네임만 정하면 들어와요.",
      url: `${origin}/join/e-code`,
    });

    // QR 코드는 눌러서 편다.
    expect(within(section).queryByRole("img", { name: /QR 코드/ })).toBeNull();
    await user.click(
      within(section).getByRole("button", { name: "QR 코드 보기" }),
    );
    expect(
      within(section).getByRole("img", { name: "편집용 링크 QR 코드" }),
    ).toBeTruthy();
    expect(
      within(section)
        .getByRole("button", { name: "QR 코드 접기" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("휴대폰에서 공유하기를 닫으면 알리지 않고, 실패하면 알린다", async () => {
    const user = userEvent.setup();
    setMobileLayout();
    const share = vi
      .fn<(data: ShareData) => Promise<void>>()
      .mockRejectedValueOnce(new DOMException("닫음", "AbortError"))
      .mockRejectedValueOnce(new DOMException("막힘", "NotAllowedError"));
    setShare(share);
    const dialog = renderDialog();
    const button = within(dialog).getByRole("button", {
      name: "편집용 링크 공유하기",
    });
    await user.click(button);
    expect(share).toHaveBeenCalledTimes(1);
    expect(within(dialog).queryByRole("alert")).toBeNull();

    await user.click(button);
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "공유하지 못했어요. 링크를 복사해 보내 주세요.",
    );
  });

  it("휴대폰에 공유하기가 없으면 카카오톡과 QR 코드만 있다", () => {
    setMobileLayout();
    const dialog = renderDialog();
    expect(
      within(dialog).queryByRole("button", { name: /공유하기/ }),
    ).toBeNull();
    expect(
      within(dialog).getByRole("button", { name: "QR 코드 보기" }),
    ).toBeTruthy();
  });
});
