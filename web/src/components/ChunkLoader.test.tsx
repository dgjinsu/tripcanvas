// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Component, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChunkLoader } from "./ChunkLoader";
import { LazyChunk } from "./lazyChunk";

// 코드 조각을 받지 못하면 그 자리에서 알리고 다시 받는다(결정 0110).

function Hello({ name }: { name: string }) {
  return <p>{name}님 화면이에요</p>;
}

function Loader({ chunk }: { chunk: LazyChunk<{ name: string }> }) {
  return (
    <ChunkLoader
      chunk={chunk}
      props={{ name: "민지" }}
      loading={<p role="status">불러오는 중이에요.</p>}
      failed={(retry) => (
        <button type="button" onClick={retry}>
          다시 시도
        </button>
      )}
    />
  );
}

class Outer extends Component<
  { children: ReactNode },
  { message: string | null }
> {
  override state = { message: null };
  static getDerivedStateFromError(error: Error) {
    return { message: error.message };
  }
  override render() {
    return this.state.message === null ? (
      this.props.children
    ) : (
      <p>바깥에서 잡았어요: {this.state.message}</p>
    );
  }
}

beforeEach(() => {
  // React가 잡은 오류를 콘솔에 남긴다.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ChunkLoader", () => {
  it("받는 동안 불러오는 중을 보이고, 받으면 값을 넘겨 그린다", async () => {
    const chunk = new LazyChunk(() => Promise.resolve(Hello));
    render(<Loader chunk={chunk} />);
    expect(screen.getByRole("status").textContent).toBe("불러오는 중이에요.");
    expect(await screen.findByText("민지님 화면이에요")).toBeTruthy();
  });

  it("받지 못하면 알리고, 다시 시도하면 새로 받는다. 다음에 그릴 때는 받은 것을 쓴다", async () => {
    const load = vi
      .fn<() => Promise<typeof Hello>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(Hello);
    const chunk = new LazyChunk(load);
    const { unmount } = render(<Loader chunk={chunk} />);

    await userEvent.click(
      await screen.findByRole("button", { name: "다시 시도" }),
    );
    expect(await screen.findByText("민지님 화면이에요")).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);

    unmount();
    render(<Loader chunk={chunk} />);
    expect(screen.getByText("민지님 화면이에요")).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("그리다 난 오류는 잡지 않고 올려 보낸다", async () => {
    const Broken = () => {
      throw new Error("화면 오류");
    };
    const chunk = new LazyChunk<{ name: string }>(() =>
      Promise.resolve(Broken),
    );
    render(
      <Outer>
        <Loader chunk={chunk} />
      </Outer>,
    );
    expect(
      await screen.findByText("바깥에서 잡았어요: 화면 오류"),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
  });
});
