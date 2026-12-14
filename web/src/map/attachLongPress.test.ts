// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachLongPress } from "./attachLongPress";
import { MARKER_ATTRIBUTE } from "./mapView";

function pointer(
  target: EventTarget,
  type: string,
  init: {
    pointerId?: number;
    pointerType?: string;
    x?: number;
    y?: number;
  } = {},
) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      pointerId: init.pointerId ?? 1,
      pointerType: init.pointerType ?? "touch",
      clientX: init.x ?? 50,
      clientY: init.y ?? 60,
    }),
  );
}

describe("attachLongPress", () => {
  let box: HTMLDivElement;
  let inner: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    box = document.createElement("div");
    inner = document.createElement("div");
    box.appendChild(inner);
    document.body.appendChild(box);
  });

  afterEach(() => {
    vi.useRealTimers();
    box.remove();
  });

  it("손가락으로 500ms 누르면 상자 기준 좌표를 넘긴다", () => {
    const onLongPress = vi.fn();
    attachLongPress(box, onLongPress);
    // 지도 라이브러리 안쪽 요소에서 일어난 이벤트도 받는다.
    pointer(inner, "pointerdown", { x: 50, y: 60 });
    vi.advanceTimersByTime(499);
    expect(onLongPress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLongPress).toHaveBeenCalledExactlyOnceWith({ x: 50, y: 60 });
  });

  it("떼거나 많이 움직이면 울리지 않는다", () => {
    const onLongPress = vi.fn();
    attachLongPress(box, onLongPress);
    pointer(inner, "pointerdown");
    pointer(inner, "pointerup");
    vi.advanceTimersByTime(1000);

    pointer(inner, "pointerdown", { x: 50, y: 60 });
    pointer(inner, "pointermove", { x: 50, y: 75 });
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("브라우저가 누르기를 취소해도 울리지 않는다", () => {
    const onLongPress = vi.fn();
    attachLongPress(box, onLongPress);
    pointer(inner, "pointerdown");
    pointer(inner, "pointercancel");
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("두 손가락이면 울리지 않는다", () => {
    const onLongPress = vi.fn();
    attachLongPress(box, onLongPress);
    pointer(inner, "pointerdown", { pointerId: 1 });
    pointer(inner, "pointerdown", { pointerId: 2, x: 200 });
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("마우스는 기본으로 받지 않는다. 마우스는 우클릭이 있다", () => {
    const onLongPress = vi.fn();
    attachLongPress(box, onLongPress);
    pointer(inner, "pointerdown", { pointerType: "mouse" });
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();

    const withMouse = vi.fn();
    attachLongPress(box, withMouse, { acceptMouse: true });
    pointer(inner, "pointerdown", { pointerType: "mouse", pointerId: 7 });
    vi.advanceTimersByTime(500);
    expect(withMouse).toHaveBeenCalledOnce();
  });

  it("핀 위에서 시작한 누르기는 무시한다", () => {
    const onLongPress = vi.fn();
    attachLongPress(box, onLongPress);
    const pin = document.createElement("button");
    pin.setAttribute(MARKER_ATTRIBUTE, "");
    const icon = document.createElement("span");
    pin.appendChild(icon);
    inner.appendChild(pin);

    pointer(icon, "pointerdown");
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();

    // 핀의 손가락을 떼면 지도에서 다시 길게 누를 수 있다.
    pointer(icon, "pointerup");
    pointer(inner, "pointerdown", { pointerId: 2 });
    vi.advanceTimersByTime(500);
    expect(onLongPress).toHaveBeenCalledOnce();
  });

  it("떼는 함수를 부르면 더는 울리지 않고 기다리던 타이머도 끈다", () => {
    const onLongPress = vi.fn();
    const detach = attachLongPress(box, onLongPress);
    pointer(inner, "pointerdown");
    detach();
    vi.advanceTimersByTime(1000);
    pointer(inner, "pointerdown", { pointerId: 2 });
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
  });
});
