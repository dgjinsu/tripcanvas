// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeMapLoader } from "../test/fakeMapView";
import { MapCanvas } from "./MapCanvas";
import { INITIAL_VIEW, MAP_AREA_ATTRIBUTE, type MapView } from "./mapView";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MapCanvas", () => {
  it("지도 상자에 지도를 만들고 지도 어댑터를 children에 넘긴다", async () => {
    const loader = fakeMapLoader();
    const onReady = vi.fn();
    render(
      <MapCanvas loadMap={loader} onReady={onReady}>
        {(map) => <p>레벨 {map.getView().level}</p>}
      </MapCanvas>,
    );

    expect(screen.getByRole("status").textContent).toBe(
      "지도를 불러오는 중이에요.",
    );
    await screen.findByText("레벨 7");
    expect(screen.queryByRole("status")).toBeNull();

    const map = loader.created();
    expect(map?.container).toBe(screen.getByTestId("map-box"));
    // 커서 보내기가 지도 위 층까지 지도로 보도록 감싼 상자에 표시를 단다.
    expect(map?.container.parentElement?.hasAttribute(MAP_AREA_ATTRIBUTE)).toBe(
      true,
    );
    expect(onReady).toHaveBeenCalledExactlyOnceWith(map);
  });

  it("처음 중심은 서울시청, 레벨 7이다", async () => {
    const loader = fakeMapLoader();
    render(<MapCanvas loadMap={loader} />);
    await vi.waitFor(() => expect(loader.created()).not.toBeNull());
    expect(loader.created()?.getView()).toEqual(INITIAL_VIEW);
    expect(INITIAL_VIEW.level).toBe(7);
    expect(INITIAL_VIEW.center.lat).toBeCloseTo(37.5665, 3);
    expect(INITIAL_VIEW.center.lng).toBeCloseTo(126.978, 3);
  });

  it("SDK를 못 불러오면 안내하고, 다시 시도할 수 있다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const working = fakeMapLoader();
    const loadMap = vi
      .fn<typeof working>()
      .mockRejectedValueOnce(new Error("네트워크"))
      .mockImplementation(working);

    render(<MapCanvas loadMap={loadMap}>{() => <p>지도 위 층</p>}</MapCanvas>);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "지도를 불러오지 못했어요",
    );
    expect(screen.queryByText("지도 위 층")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    await screen.findByText("지도 위 층");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(loadMap).toHaveBeenCalledTimes(2);
  });

  it("실패 글을 받으면 다시 시도 대신 그 글을 보이고 알린다 (결정 0077)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onFailed = vi.fn();
    render(
      <MapCanvas
        loadMap={() => Promise.reject(new Error("인터넷 없음"))}
        failedNote="인터넷이 없어 지도를 띄우지 못했어요."
        onFailed={onFailed}
      />,
    );
    expect(
      await screen.findByText("인터넷이 없어 지도를 띄우지 못했어요."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it("지도를 만들다 실패해도 안내한다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const loadMap = () =>
      Promise.resolve((): MapView => {
        throw new Error("카카오 오류");
      });
    render(<MapCanvas loadMap={loadMap} />);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "지도를 불러오지 못했어요",
    );
  });

  it("치우면 어댑터의 이벤트를 떼고 onReady(null)을 부른다", async () => {
    const loader = fakeMapLoader();
    const onReady = vi.fn();
    const { unmount } = render(
      <MapCanvas loadMap={loader} onReady={onReady} />,
    );
    await vi.waitFor(() => expect(loader.created()).not.toBeNull());
    const map = loader.created()!;
    const destroy = vi.spyOn(map, "destroy");

    unmount();
    expect(destroy).toHaveBeenCalledOnce();
    expect(onReady).toHaveBeenLastCalledWith(null);
  });
});
