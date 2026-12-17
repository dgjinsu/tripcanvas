// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tripDays } from "../trip/days";
import { LodgingPanel } from "./LodgingPanel";
import { NO_COMMENTS } from "./commentsSeen";
import type { LodgingRow } from "./lodgingViews";

type Props = ComponentProps<typeof LodgingPanel>;

function row(id: string, patch: Partial<LodgingRow> = {}): LodgingRow {
  return {
    id,
    label: id,
    located: "ok",
    position: null,
    placeId: null,
    imageUrl: null,
    sourceUrl: null,
    price: null,
    memo: "",
    createdBy: null,
    voters: [],
    comments: NO_COMMENTS,
    state: { status: "candidate" },
    centerDistance: null,
    ...patch,
  };
}

function show(patch: Partial<Props> = {}) {
  const props: Props = {
    rows: [row("바다 호텔", { voters: ["me"] }), row("역 앞 호텔")],
    lodging: { nightCount: 2, nights: new Map() },
    days: tripDays("2027-03-13", "2027-03-15"),
    startDate: "2027-03-13",
    endDate: "2027-03-15",
    participants: [],
    meId: "me",
    canEdit: true,
    hasCenter: false,
    onlyLodging: true,
    findStation: vi.fn(() => new Promise<never>(() => {})),
    onOnlyLodging: vi.fn(),
    onPaste: vi.fn(),
    onSelect: vi.fn(),
    onRetry: vi.fn(),
    onVote: vi.fn(),
    onPrice: vi.fn(),
    onMemo: vi.fn(),
    onConfirm: vi.fn(),
    onUnconfirm: vi.fn(),
    onClose: vi.fn(),
    ...patch,
  };
  return { props, ...render(<LodgingPanel {...props} />) };
}

afterEach(() => {
  cleanup();
});

describe("후보가 없을 때", () => {
  it("정렬과 가격 안내 대신 링크를 붙여 넣으라고 한다", async () => {
    const { props } = show({ rows: [] });
    expect(screen.queryByRole("group", { name: "정렬" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "지도에 숙소만 보기" }),
    ).toBeNull();
    expect(screen.queryByText(/직접 적어요/)).toBeNull();
    expect(screen.getByText("아직 숙소 후보가 없어요")).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "숙소 링크 붙여넣기" }),
    );
    expect(props.onPaste).toHaveBeenCalledOnce();
  });

  it("보기 권한이면 단추가 없다", () => {
    show({ rows: [], canEdit: false });
    expect(
      screen.queryByRole("button", { name: "숙소 링크 붙여넣기" }),
    ).toBeNull();
  });
});

describe("메모 칸", () => {
  const memoOf = (name: string) =>
    screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: `${name} 한 줄 메모`,
    });

  it("Enter를 누르면 줄바꿈 없이 한 번만 쓴다", async () => {
    const user = userEvent.setup();
    const { props } = show();
    await user.type(memoOf("바다 호텔"), "조식 포함{Enter}");
    await user.tab();
    expect(props.onMemo).toHaveBeenCalledTimes(1);
    expect(props.onMemo).toHaveBeenCalledWith("바다 호텔", "조식 포함");
  });

  it("한글을 조합하는 중의 Enter는 줄바꿈 입력이 올 때 쓴다", () => {
    const { props } = show();
    const memo = memoOf("바다 호텔");
    memo.focus();
    fireEvent.input(memo, { target: { value: "조식" } });
    fireEvent.keyDown(memo, { key: "Enter", isComposing: true });
    expect(props.onMemo).not.toHaveBeenCalled();
    fireEvent.input(memo, {
      target: { value: "조식\n" },
      inputType: "insertLineBreak",
    });
    fireEvent.blur(memo);
    expect(props.onMemo).toHaveBeenCalledTimes(1);
    expect(props.onMemo).toHaveBeenCalledWith("바다 호텔", "조식");
  });

  it("글 가운데에서 온 줄바꿈 입력은 빈칸을 끼우지 않고, 고치지 않았으면 쓰지 않는다", () => {
    const { props } = show({ rows: [row("바다 호텔", { memo: "주차가능" })] });
    const memo = memoOf("바다 호텔");
    const breakAt = (value: string) =>
      fireEvent.input(memo, {
        target: { value },
        inputType: "insertLineBreak",
      });
    breakAt("주차\n가능");
    expect(props.onMemo).not.toHaveBeenCalled();
    fireEvent.input(memo, { target: { value: "주차장가능" } });
    breakAt("주차장\n가능");
    expect(props.onMemo).toHaveBeenCalledTimes(1);
    expect(props.onMemo).toHaveBeenCalledWith("바다 호텔", "주차장가능");
  });

  it("여러 줄을 붙여 넣으면 한 줄로 잇는다", () => {
    const { props } = show();
    const memo = memoOf("바다 호텔");
    fireEvent.input(memo, { target: { value: "조식 포함\r\n주차 가능" } });
    fireEvent.blur(memo);
    expect(props.onMemo).toHaveBeenCalledWith(
      "바다 호텔",
      "조식 포함 주차 가능",
    );
  });

  it("초점만 왔다 가거나 Esc로 버리면 쓰지 않는다", async () => {
    const user = userEvent.setup();
    const { props } = show();
    await user.click(memoOf("바다 호텔"));
    await user.tab();
    await user.type(memoOf("역 앞 호텔"), "버릴 글{Escape}");
    await user.tab();
    expect(props.onMemo).not.toHaveBeenCalled();
  });
});

describe("밤 고르기", () => {
  const picker = (name: string) =>
    screen.queryByRole("group", { name: `${name}에서 묵을 밤을 골라요` });

  it("줄의 확정을 누르면 초점이 밤 고르기로 가고, Esc는 밤 고르기만 닫는다", async () => {
    const user = userEvent.setup();
    const onWindowKey = vi.fn();
    window.addEventListener("keydown", onWindowKey);
    show();
    const open = screen.getByRole("button", { name: "역 앞 호텔 확정" });
    await user.click(open);
    expect(document.activeElement).toBe(picker("역 앞 호텔"));
    await user.keyboard("{Escape}");
    expect(picker("역 앞 호텔")).toBeNull();
    expect(document.activeElement).toBe(open);
    // 창의 Esc는 패널을 닫는다. 거기까지 가지 않는다.
    expect(onWindowKey).not.toHaveBeenCalled();
    window.removeEventListener("keydown", onWindowKey);
  });

  it("열려 있는데 다시 눌러도 초점이 밤 고르기로 가고, 고른 밤은 남는다", async () => {
    const user = userEvent.setup();
    show();
    const open = screen.getByRole("button", { name: "역 앞 호텔 확정" });
    await user.click(open);
    await user.click(screen.getByRole("checkbox", { name: /^1박째/ }));
    await user.click(open);
    expect(document.activeElement).toBe(picker("역 앞 호텔"));
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(1);
  });

  it("1등 카드에서 열어 취소하면 카드로, 확정하면 그 숙소의 줄로 초점이 간다", async () => {
    const user = userEvent.setup();
    const { props } = show();
    await user.click(screen.getByRole("button", { name: "이 숙소로 확정" }));
    await user.click(screen.getByRole("button", { name: "취소" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "이 숙소로 확정" }),
    );
    await user.click(screen.getByRole("button", { name: "이 숙소로 확정" }));
    await user.click(
      within(picker("바다 호텔")!).getByRole("button", { name: "확정" }),
    );
    expect(props.onConfirm).toHaveBeenCalledWith("바다 호텔", [1, 2]);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "바다 호텔 확정" }),
    );
  });
});

describe("밤 고르기를 연 숙소가 사라졌다 돌아올 때", () => {
  it("다시 열지 않고, 쓰던 메모의 초점과 초안을 지킨다", async () => {
    const user = userEvent.setup();
    const { props, rerender } = show();
    await user.click(screen.getByRole("button", { name: "역 앞 호텔 확정" }));
    rerender(<LodgingPanel {...props} rows={props.rows.slice(0, 1)} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    const memo = screen.getByRole("textbox", { name: "바다 호텔 한 줄 메모" });
    await user.type(memo, "주차");
    rerender(<LodgingPanel {...props} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(document.activeElement).toBe(memo);
    expect(props.onMemo).not.toHaveBeenCalled();
  });
});

describe("가격 칸", () => {
  const priceOf = () =>
    screen.getByRole<HTMLInputElement>("textbox", {
      name: "바다 호텔 1박 가격",
    });

  it("한글을 조합하는 중의 Enter는 조합이 끝난 글로 한 번만 쓴다", () => {
    const { props } = show();
    const price = priceOf();
    price.focus();
    fireEvent.compositionStart(price);
    fireEvent.input(price, { target: { value: "14만" } });
    fireEvent.keyDown(price, {
      key: "Enter",
      code: "Enter",
      isComposing: true,
    });
    expect(props.onPrice).not.toHaveBeenCalled();
    fireEvent.compositionEnd(price);
    fireEvent.keyDown(price, { key: "Enter", code: "Enter" });
    fireEvent.blur(price);
    expect(props.onPrice).toHaveBeenCalledTimes(1);
    expect(props.onPrice).toHaveBeenCalledWith("바다 호텔", 140_000);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("읽지 못한 알림은 남이 가격을 바꾸면 사라진다", async () => {
    const user = userEvent.setup();
    const { props, rerender } = show();
    await user.type(priceOf(), "비싸요{Enter}");
    expect(screen.getByRole("alert")).toBeTruthy();
    rerender(
      <LodgingPanel {...props} rows={[row("바다 호텔", { price: 90_000 })]} />,
    );
    expect(priceOf().value).toBe("9만 원");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("상태마다 보이는 것", () => {
  it("보기 권한이면 가격과 메모를 글로 보여 주고 고치라는 안내를 뺀다", () => {
    show({
      canEdit: false,
      rows: [row("바다 호텔", { price: 1_285_000, memo: "조식 포함" })],
    });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("128만 5,000원")).toBeTruthy();
    expect(screen.getByText("조식 포함")).toBeTruthy();
    expect(screen.queryByText(/바로 고칠 수 있어요/)).toBeNull();
  });

  it("일부 밤을 정했으면 1등은 남은 후보 중에서라고 적는다", () => {
    show({
      rows: [
        row("바다 호텔", {
          voters: ["me", "b"],
          state: { status: "confirmed", nights: [1] },
        }),
        row("역 앞 호텔", { voters: ["me"] }),
      ],
      lodging: {
        nightCount: 2,
        nights: new Map([[1, { pinId: "바다 호텔", by: "me", at: 1 }]]),
      },
    });
    expect(
      screen.getByText("남은 후보 중에서는 역 앞 호텔이 1표로 1등이에요"),
    ).toBeTruthy();
  });

  it("사진을 받지 못하면 빈 사진 자리를 둔다", () => {
    const { container } = show({
      rows: [row("바다 호텔", { imageUrl: "https://example.invalid/a.jpg" })],
    });
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("사진")).toBeTruthy();
  });

  it("숫자로 읽을 수 없는 가격은 쓰지 않고 칸에 이어 알린다", async () => {
    const user = userEvent.setup();
    const { props } = show();
    const price = screen.getByRole("textbox", { name: "바다 호텔 1박 가격" });
    await user.type(price, "비싸요{Enter}");
    expect(props.onPrice).not.toHaveBeenCalled();
    expect(price.getAttribute("aria-describedby")).toBe(
      screen.getByRole("alert").id,
    );
  });
});
