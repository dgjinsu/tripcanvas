// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocationProbe } from "../test/LocationProbe";
import { PushOpenListener } from "./PushOpenListener";
import { OPEN_PIN_MESSAGE, WHERE_MESSAGE } from "./pushNotice";

const TRIP = "0195a7c2-1111-7000-8000-000000000001";

class FakeWorkers extends EventTarget {
  startMessages = vi.fn();
}

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

function show() {
  const workers = new FakeWorkers();
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: workers,
  });
  render(
    <MemoryRouter initialEntries={["/"]}>
      <PushOpenListener />
      <LocationProbe />
    </MemoryRouter>,
  );
  const send = (data: unknown, origin = window.location.origin) =>
    act(() => {
      workers.dispatchEvent(new MessageEvent("message", { data, origin }));
    });
  return { workers, send };
}

const location = () => screen.getByTestId("location").textContent;

describe("PushOpenListener (결정 0092)", () => {
  it("서비스 워커가 장소를 열라고 하면 그 여행의 그 장소로 옮긴다", () => {
    const { workers, send } = show();
    expect(workers.startMessages).toHaveBeenCalledOnce();

    send({ type: OPEN_PIN_MESSAGE, tripId: TRIP, pinId: "pin-1" });

    expect(location()).toBe(`/trips/${TRIP}?pin=pin-1`);
  });

  it("모양이 틀리거나 다른 출처의 메시지는 버린다", () => {
    const { send } = show();

    send({ type: OPEN_PIN_MESSAGE, tripId: "//evil.example", pinId: "x" });
    send({ type: "other", tripId: TRIP, pinId: "pin-1" });
    send(
      { type: OPEN_PIN_MESSAGE, tripId: TRIP, pinId: "pin-1" },
      "https://evil.example",
    );

    expect(location()).toBe("/");
  });

  it("지금 어디냐고 물으면 받은 포트로 지금 주소를 돌려준다. 옮기지 않는다", () => {
    const { workers } = show();
    const port = { postMessage: vi.fn() };
    // jsdom의 MessageEvent는 진짜 MessagePort만 받아서 이벤트에 직접 단다.
    const event = new Event("message");
    Object.defineProperties(event, {
      data: { value: { type: WHERE_MESSAGE } },
      origin: { value: window.location.origin },
      ports: { value: [port] },
    });

    act(() => {
      workers.dispatchEvent(event);
    });

    expect(port.postMessage).toHaveBeenCalledExactlyOnceWith(
      window.location.href,
    );
    expect(location()).toBe("/");
  });
});
