import { useLocation } from "react-router";

/** 테스트에서 지금 주소를 읽게 화면에 적어 둔다. */
export function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname + location.search}
    </output>
  );
}
