import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import App from "./App";

describe("App", () => {
  it("서비스 이름을 보여 준다", () => {
    expect(renderToStaticMarkup(<App />)).toContain("트립캔버스");
  });
});
