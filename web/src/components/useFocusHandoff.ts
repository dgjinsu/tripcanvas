import { useEffect, useRef, type RefObject } from "react";

/**
 * 누른 단추가 사라지고 그 자리에 다른 것이 나올 때 초점을 넘긴다.
 * 단추를 누르는 자리에서 `handoff()`를 부르면, 다음에 그린 화면의 `data-focus-next` 요소로 초점을 옮긴다.
 * 남이 바꿔서 달라진 화면에는 부르지 않으므로 초점을 뺏지 않는다.
 */
export function useFocusHandoff<T extends HTMLElement>(): [
  RefObject<T | null>,
  () => void,
] {
  const box = useRef<T>(null);
  const pending = useRef(false);
  useEffect(() => {
    if (pending.current) {
      pending.current = false;
      box.current?.querySelector<HTMLElement>("[data-focus-next]")?.focus();
    }
  });
  return [
    box,
    () => {
      pending.current = true;
    },
  ];
}
