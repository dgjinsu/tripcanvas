// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Awareness } from "y-protocols/awareness";
import {
  createAwarenessGroup,
  destroyAwareness,
  leave,
} from "../test/awarenessPair";
import { setPresenceField } from "./awareness";
import { createPeopleStore } from "./peopleStore";
import { PresenceAvatars } from "./PresenceAvatars";

const me = { id: "p-me", nickname: "나", color: "#2563EB" };
const minji = { id: "p-minji", nickname: "민지", color: "#DB2777" };
const junho = { id: "p-junho", nickname: "준호", color: "#047857" };

let group: Awareness[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  destroyAwareness(...group);
  group = [];
  vi.useRealTimers();
});

const names = () =>
  within(screen.getByRole("list", { name: "접속 중인 사람" }))
    .getAllByRole("listitem")
    .map((item) => item.textContent);

describe("PresenceAvatars", () => {
  it("접속 중인 사람을 참여자 id로 묶어 한 번씩, 나를 맨 앞에 보여 준다", () => {
    group = createAwarenessGroup(4);
    const [mine, laptop, phone, other] = group as [
      Awareness,
      Awareness,
      Awareness,
      Awareness,
    ];
    setPresenceField(mine, "participant", me);
    setPresenceField(laptop, "participant", minji);
    setPresenceField(phone, "participant", minji);
    setPresenceField(other, "participant", junho);

    render(<PresenceAvatars awareness={mine} />);
    expect(names()).toEqual(["나나 (나)", "민민지", "준준호"]);
    expect(screen.getByTitle("민지")).toBeTruthy();

    // 민지가 기기 하나를 닫아도 아직 접속 중이다.
    act(() => leave(laptop, [mine, phone, other]));
    expect(names()).toEqual(["나나 (나)", "민민지", "준준호"]);

    act(() => leave(phone, [mine, other]));
    expect(names()).toEqual(["나나 (나)", "준준호"]);
  });

  it("참여자를 보내기 전의 기기는 보여 주지 않는다. 아무도 없으면 그리지 않는다", () => {
    group = createAwarenessGroup(2);
    const [mine, other] = group as [Awareness, Awareness];
    const { container } = render(<PresenceAvatars awareness={mine} />);
    expect(container.innerHTML).toBe("");

    act(() => setPresenceField(other, "participant", junho));
    expect(names()).toEqual(["준준호"]);
  });
});

describe("접속 중인 사람 목록", () => {
  it("커서만 움직이면 알리지 않는다. 사람이 바뀌면 알린다", () => {
    group = createAwarenessGroup(2);
    const [mine, other] = group as [Awareness, Awareness];
    setPresenceField(other, "participant", minji);
    const store = createPeopleStore(mine);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const before = store.getSnapshot();

    setPresenceField(other, "cursor", { lat: 37, lng: 127, t: 1 });
    setPresenceField(other, "cursor", { lat: 37.1, lng: 127, t: 2 });
    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(before);

    setPresenceField(mine, "participant", me);
    expect(listener).toHaveBeenCalledOnce();
    expect(store.getSnapshot().map((p) => p.nickname)).toEqual(["나", "민지"]);

    unsubscribe();
    setPresenceField(other, "participant", junho);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("구독이 여럿이어도 모두 알린다", () => {
    group = createAwarenessGroup(2);
    const [mine, other] = group as [Awareness, Awareness];
    const store = createPeopleStore(mine);
    const first = vi.fn();
    const second = vi.fn();
    store.subscribe(first);
    store.subscribe(second);
    setPresenceField(other, "participant", minji);
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
  });
});
