// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { InviteCodes, Participant, Trip } from "../api/endpoints";
import { InviteDialog } from "./InviteDialog";
import { TripSettingsDialog } from "./TripSettingsDialog";
import type { LeaveTool, OwnerTools } from "./tripManage";
import * as Y from "yjs";
import { createKakaoPin } from "../collab/pins";
import { confirmPin } from "../collab/route";

const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "부산",
};

const participants: Participant[] = [
  { id: "p-owner", nickname: "진수", color: "#2563EB", owner: true },
  { id: "p-minji", nickname: "민지", color: "#DB2777", owner: false },
  { id: "p-junho", nickname: "준호", color: "#047857", owner: false },
  {
    id: "p-gone",
    nickname: "서연",
    color: "#B45309",
    owner: false,
    removed: true,
  },
];

function ownerTools(
  invites: InviteCodes = { edit: "e-code", view: "v-code" },
  overrides: Partial<OwnerTools> = {},
): OwnerTools {
  return {
    invites,
    renewInvite: vi.fn(() => Promise.resolve()),
    closeInvite: vi.fn(() => Promise.resolve()),
    removeParticipant: vi.fn(() => Promise.resolve()),
    deleteTrip: vi.fn(() => Promise.resolve()),
    setArchived: vi.fn(() => Promise.resolve()),
    copyTrip: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

function leaveTool(
  run: () => Promise<void>,
  unsent = { value: false, listeners: new Set<() => void>() },
): LeaveTool {
  return {
    run,
    hasUnsent: () => unsent.value,
    subscribeUnsent: (listener) => {
      unsent.listeners.add(listener);
      return () => unsent.listeners.delete(listener);
    },
  };
}

afterEach(() => {
  cleanup();
});

describe("초대 다이얼로그 (W05)", () => {
  it("만든 사람에게 두 링크, 새로 만들기, 접속 여부가 붙은 참여자를 보여 준다", async () => {
    const user = userEvent.setup();
    const owner = ownerTools();
    const onClose = vi.fn();
    render(
      <InviteDialog
        tripTitle={trip.title}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set(["p-owner", "p-minji"])}
        owner={owner}
        onClose={onClose}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "초대" });
    expect(
      within(dialog).getByRole<HTMLInputElement>("textbox", {
        name: "편집용 링크",
      }).value,
    ).toBe(`${window.location.origin}/join/e-code`);
    expect(
      within(dialog).getByRole<HTMLInputElement>("textbox", {
        name: "보기용 링크",
      }).value,
    ).toBe(`${window.location.origin}/join/v-code`);

    // 내보낸 서연은 목록에 없다.
    expect(within(dialog).getByText("참여자 3명 · 2명 접속 중")).toBeTruthy();
    expect(within(dialog).queryByText("서연")).toBeNull();
    const row = (name: string) => within(dialog).getByText(name).closest("li")!;
    expect(row("진수").textContent).toContain("만든 사람");
    expect(row("진수").textContent).toContain("(나)");
    expect(row("민지").textContent).toContain("접속 중");
    expect(row("준호").textContent).toContain("지금 없음");
    // 만든 사람은 내보낼 수 없다.
    expect(
      within(row("진수")).queryByRole("button", { name: /내보내기/ }),
    ).toBeNull();

    await user.click(
      within(dialog).getByRole("button", { name: "보기용 링크 새로 만들기" }),
    );
    expect(owner.renewInvite).toHaveBeenCalledWith("VIEW");
    expect(
      await within(dialog).findByText(
        "보기용 링크를 새로 만들었어요. 새 링크를 보내 주세요.",
      ),
    ).toBeTruthy();

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("내보내기는 한 번 더 묻고, 고른 사람을 내보낸다", async () => {
    const user = userEvent.setup();
    const owner = ownerTools();
    render(
      <InviteDialog
        tripTitle={trip.title}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        owner={owner}
        onClose={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button", { name: "민지 내보내기" }));
    const confirm = screen.getByRole("group", { name: "내보내기 확인" });
    expect(confirm.textContent).toContain("민지님을 내보낼까요?");
    expect(owner.removeParticipant).not.toHaveBeenCalled();

    await user.click(within(confirm).getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("group", { name: "내보내기 확인" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "민지 내보내기" }));
    await user.click(
      within(screen.getByRole("group", { name: "내보내기 확인" })).getByRole(
        "button",
        { name: "내보내기" },
      ),
    );
    expect(owner.removeParticipant).toHaveBeenCalledWith("p-minji");
    expect(await screen.findByText("민지님을 내보냈어요.")).toBeTruthy();
  });

  it("내보내기가 실패하면 안내하고 묻는 칸을 그대로 둔다", async () => {
    const user = userEvent.setup();
    const owner = ownerTools(undefined, {
      removeParticipant: () =>
        Promise.reject(new ApiError(404, "NOT_FOUND", null)),
    });
    render(
      <InviteDialog
        tripTitle={trip.title}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        owner={owner}
        onClose={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button", { name: "준호 내보내기" }));
    await user.click(
      within(screen.getByRole("group", { name: "내보내기 확인" })).getByRole(
        "button",
        { name: "내보내기" },
      ),
    );
    expect(
      await screen.findByText("이미 내보낸 사람이거나 없는 여행이에요."),
    ).toBeTruthy();
    expect(screen.getByRole("group", { name: "내보내기 확인" })).toBeTruthy();
  });

  it("닫힌 링크는 칸 대신 안내를 보여 준다", () => {
    render(
      <InviteDialog
        tripTitle={trip.title}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        owner={ownerTools({ edit: "e-code", view: null })}
        onClose={() => undefined}
      />,
    );
    expect(screen.queryByRole("textbox", { name: "보기용 링크" })).toBeNull();
    expect(screen.getByText(/링크가 닫혀 있어요/)).toBeTruthy();
  });

  it("만든 사람이 아니면 참여자 목록만 보여 준다", () => {
    render(
      <InviteDialog
        tripTitle={trip.title}
        participants={participants}
        meId="p-minji"
        onlineIds={new Set(["p-minji"])}
        owner={null}
        onClose={() => undefined}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "참여자" });
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(
      within(dialog).queryByRole("button", { name: /내보내기/ }),
    ).toBeNull();
    expect(within(dialog).queryByText(/새로 만들기/)).toBeNull();
    expect(
      within(dialog).getByText("민지").closest("li")?.textContent,
    ).toContain("(나)");
    expect(
      within(dialog).queryByRole("button", { name: "여행에서 나가기" }),
    ).toBeNull();
  });

  it("여행에서 나가기는 한 번 더 묻고, 취소하면 단추로 초점을 돌려준다 (결정 0085)", async () => {
    const user = userEvent.setup();
    const onLeave = vi.fn(() => Promise.resolve());
    render(
      <InviteDialog
        tripTitle={trip.title}
        participants={participants}
        meId="p-minji"
        onlineIds={new Set()}
        owner={null}
        leave={leaveTool(onLeave)}
        onClose={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button", { name: "여행에서 나가기" }));
    const confirm = screen.getByRole("group", {
      name: "여행에서 나가기 확인",
    });
    expect(document.activeElement).toBe(confirm);
    expect(confirm.textContent).toContain("‘부산 2박 3일’에서 나갈까요?");
    expect(confirm.textContent).toContain("남긴 핀과 표는 그대로 있어요.");

    await user.click(within(confirm).getByRole("button", { name: "취소" }));
    expect(onLeave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "여행에서 나가기" }),
    );

    await user.click(screen.getByRole("button", { name: "여행에서 나가기" }));
    await user.click(
      within(
        screen.getByRole("group", { name: "여행에서 나가기 확인" }),
      ).getByRole("button", { name: "나가기" }),
    );
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it("서버에 보내지 못한 변경이 있으면 다 보낼 때까지 나가지 못한다", async () => {
    const user = userEvent.setup();
    const onLeave = vi.fn(() => Promise.resolve());
    const unsent = { value: true, listeners: new Set<() => void>() };
    render(
      <InviteDialog
        tripTitle={trip.title}
        participants={participants}
        meId="p-minji"
        onlineIds={new Set()}
        owner={null}
        leave={leaveTool(onLeave, unsent)}
        onClose={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button", { name: "여행에서 나가기" }));
    const leave = screen.getByRole("button", { name: "나가기" });
    expect(
      screen.getByText(/아직 서버에 보내지 못한 변경이 있어요/),
    ).toBeTruthy();
    expect((leave as HTMLButtonElement).disabled).toBe(true);

    unsent.value = false;
    act(() => unsent.listeners.forEach((listener) => listener()));
    expect((leave as HTMLButtonElement).disabled).toBe(false);
    expect(
      screen.queryByText(/아직 서버에 보내지 못한 변경이 있어요/),
    ).toBeNull();
    await user.click(leave);
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it("나가기가 실패하면 안내하고 묻는 칸을 그대로 둔다", async () => {
    const user = userEvent.setup();
    render(
      <InviteDialog
        tripTitle={trip.title}
        participants={participants}
        meId="p-minji"
        onlineIds={new Set()}
        owner={null}
        leave={leaveTool(() => Promise.reject(new ApiError(0, null, null)))}
        onClose={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button", { name: "여행에서 나가기" }));
    await user.click(screen.getByRole("button", { name: "나가기" }));
    expect(
      await screen.findByText(
        "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "여행에서 나가기 확인" }),
    ).toBeTruthy();
  });
});

describe("여행 설정 (W43)", () => {
  it("만든 사람에게 기본 정보, 참여자, 링크 관리, 위험 구역을 보여 준다", async () => {
    const user = userEvent.setup();
    const owner = ownerTools();
    render(
      <TripSettingsDialog
        trip={trip}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        onSave={() => Promise.resolve()}
        owner={owner}
        onClose={() => undefined}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "여행 설정" });
    expect(within(dialog).getByRole("form", { name: "기본" })).toBeTruthy();
    expect(within(dialog).getByRole("region", { name: "참여자" })).toBeTruthy();

    const links = within(dialog).getByRole("region", { name: "링크 관리" });
    await user.click(
      within(links).getByRole("button", { name: "편집용 링크 새로 만들기" }),
    );
    expect(owner.renewInvite).toHaveBeenCalledWith("EDIT");
    const viewSwitch = within(links).getByRole("switch", {
      name: "보기용 링크 켜기",
    });
    expect((viewSwitch as HTMLInputElement).checked).toBe(true);
    await user.click(viewSwitch);
    expect(owner.closeInvite).toHaveBeenCalledWith("VIEW");
  });

  it("꺼진 링크를 켜면 새 링크를 만든다", async () => {
    const user = userEvent.setup();
    const owner = ownerTools({ edit: null, view: "v-code" });
    render(
      <TripSettingsDialog
        trip={trip}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        owner={owner}
        onClose={() => undefined}
      />,
    );
    const editSwitch = screen.getByRole<HTMLInputElement>("switch", {
      name: "편집용 링크 켜기",
    });
    expect(editSwitch.checked).toBe(false);
    await user.click(editSwitch);
    expect(owner.renewInvite).toHaveBeenCalledWith("EDIT");
  });

  it("복사해서 새 여행은 제목과 기간을 고르게 하고 문서와 값을 넘긴다", async () => {
    const user = userEvent.setup();
    const owner = ownerTools();
    const doc = new Y.Doc();
    const ctx = { participantId: "p-owner", origin: "test" };
    const pin = createKakaoPin(doc, { placeId: "1", query: "부산타워" }, ctx);
    confirmPin(doc, pin, 3, ctx);
    const view = render(
      <TripSettingsDialog
        trip={trip}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        owner={owner}
        copySource={{ status: "loading" }}
        onClose={() => undefined}
      />,
    );
    const copy = screen.getByRole("region", { name: "복사" });
    await user.click(
      within(copy).getByRole("button", { name: "복사해서 새 여행" }),
    );
    const dialog = screen.getByRole("dialog", { name: "복사해서 새 여행" });
    expect(within(dialog).getByRole("status").textContent).toContain(
      "불러오는 중",
    );

    view.rerender(
      <TripSettingsDialog
        trip={trip}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        owner={owner}
        copySource={{ status: "ready", doc }}
        onClose={() => undefined}
      />,
    );
    const title = within(dialog).getByLabelText<HTMLInputElement>("제목");
    expect(title.value).toBe("부산 2박 3일 복사본");
    expect(dialog.textContent).toContain("장소 1곳, 준비물 0개");
    expect(dialog.textContent).toContain("표, 댓글, 가계부");

    const end = within(dialog).getByLabelText("끝 날짜");
    await user.clear(end);
    await user.type(end, "2026-03-15");
    expect(dialog.textContent).toContain(
      "Day 3의 장소 1곳은 Day를 정하지 않은 확정 장소로 들어가요.",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "복사해서 만들기" }),
    );
    await waitFor(() =>
      expect(owner.copyTrip).toHaveBeenCalledWith(doc, {
        title: "부산 2박 3일 복사본",
        startDate: "2026-03-14",
        endDate: "2026-03-15",
        region: "부산",
        country: "KR",
        timeZone: "",
      }),
    );
  });

  it("만든 사람이 아니면 복사 단추가 없다", () => {
    render(
      <TripSettingsDialog
        trip={trip}
        participants={participants}
        meId="p-minji"
        onlineIds={new Set()}
        onSave={() => Promise.resolve()}
        owner={null}
        onClose={() => undefined}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "복사해서 새 여행" }),
    ).toBeNull();
  });

  it("보관은 묻지 않고 바로 하고, 보관한 여행은 되돌리기를 보여 준다 (결정 0108)", async () => {
    const user = userEvent.setup();
    const owner = ownerTools();
    const { rerender } = render(
      <TripSettingsDialog
        trip={trip}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        owner={owner}
        onClose={() => undefined}
      />,
    );
    const section = screen.getByRole("region", { name: "보관" });
    expect(section.textContent).toContain("모두의 목록에서 접혀요");
    await user.click(
      within(section).getByRole("button", { name: "여행 보관하기" }),
    );
    expect(owner.setArchived).toHaveBeenCalledWith(true);

    rerender(
      <TripSettingsDialog
        trip={{ ...trip, archivedAt: "2026-12-22T01:00:00Z" }}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        owner={owner}
        onClose={() => undefined}
      />,
    );
    expect(section.textContent).toContain("보관한 여행이에요.");
    await user.click(
      within(section).getByRole("button", { name: "보관 되돌리기" }),
    );
    expect(owner.setArchived).toHaveBeenLastCalledWith(false);
  });

  it("보관이 실패하면 안내한다", async () => {
    const user = userEvent.setup();
    const owner = ownerTools(undefined, {
      setArchived: vi.fn(() =>
        Promise.reject(new ApiError(0, null, "network")),
      ),
    });
    render(
      <TripSettingsDialog
        trip={trip}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        owner={owner}
        onClose={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button", { name: "여행 보관하기" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "서버에 연결하지 못했어요",
    );
  });

  it("만든 사람이 아니면 보관 단추가 없다", () => {
    render(
      <TripSettingsDialog
        trip={trip}
        participants={participants}
        meId="p-minji"
        onlineIds={new Set()}
        onSave={() => Promise.resolve()}
        owner={null}
        onClose={() => undefined}
      />,
    );
    expect(screen.queryByRole("region", { name: "보관" })).toBeNull();
  });

  it("여행 삭제는 한 번 더 묻고 지운다", async () => {
    const user = userEvent.setup();
    const owner = ownerTools();
    render(
      <TripSettingsDialog
        trip={trip}
        participants={participants}
        meId="p-owner"
        onlineIds={new Set()}
        owner={owner}
        onClose={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button", { name: "여행 삭제" }));
    const confirm = screen.getByRole("group", { name: "여행 삭제 확인" });
    expect(confirm.textContent).toContain("‘부산 2박 3일’을 지울까요?");
    expect(owner.deleteTrip).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "지우기" }));
    await waitFor(() => expect(owner.deleteTrip).toHaveBeenCalled());
  });

  it("Tab은 대화상자 안에서만 돌고, 삭제 확인은 초점을 받는다", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">뒤 화면</button>
        <TripSettingsDialog
          trip={trip}
          participants={participants}
          meId="p-owner"
          onlineIds={new Set()}
          owner={ownerTools()}
          onClose={() => undefined}
        />
      </>,
    );
    const dialog = screen.getByRole("dialog");
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "여행 삭제" }),
    );
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(dialog.querySelector("button, input"));

    await user.click(screen.getByRole("button", { name: "여행 삭제" }));
    expect(document.activeElement).toBe(
      screen.getByRole("group", { name: "여행 삭제 확인" }),
    );
    await user.click(screen.getByRole("button", { name: "취소" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "여행 삭제" }),
    );
  });

  it("편집 권한의 손님은 기본 정보만 고친다", () => {
    render(
      <TripSettingsDialog
        trip={trip}
        participants={participants}
        meId="p-minji"
        onlineIds={new Set()}
        onSave={() => Promise.resolve()}
        owner={null}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByRole("form", { name: "기본" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "링크 관리" })).toBeNull();
    expect(screen.queryByRole("region", { name: "위험 구역" })).toBeNull();
    expect(screen.queryByRole("button", { name: /내보내기/ })).toBeNull();
  });
});

describe("참여자 줄의 보기 전용 (결정 0103)", () => {
  it("보기 링크로만 들어온 사람에게 보기 전용을 적는다. role이 없으면 적지 않는다", () => {
    render(
      <InviteDialog
        tripTitle={trip.title}
        participants={[
          ...participants,
          {
            id: "p-mom",
            nickname: "엄마",
            color: "#7048E8",
            owner: false,
            role: "VIEW",
          },
        ]}
        meId="p-minji"
        onlineIds={new Set()}
        owner={null}
        onClose={vi.fn()}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "참여자" });
    const row = (name: string) => within(dialog).getByText(name).closest("li")!;
    expect(row("엄마").textContent).toContain("보기 전용");
    expect(row("준호").textContent).not.toContain("보기 전용");
  });
});
