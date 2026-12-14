import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import App from "../App";
import { LocationProbe } from "./LocationProbe";

/** 앱 전체를 주소 하나에서 띄운다. 지금 주소는 `data-testid="location"`에 보인다. */
export function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <LocationProbe />
    </MemoryRouter>,
  );
}
