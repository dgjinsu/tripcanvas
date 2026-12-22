import { describe, expect, it } from "vitest";
import { makeQr, qrPath, type QrModules } from "./qrMatrix";

function modules(rows: string[]): QrModules {
  return {
    size: rows.length,
    get: (x, y) => rows[y]?.[x] === "#",
  };
}

describe("QR 코드 그리기", () => {
  it("켜진 칸을 줄마다 가로로 이어 빈칸만큼 밀어 그린다", () => {
    const code = modules(["##.", ".#.", "#.#"]);
    expect(qrPath(code, 2)).toBe(
      "M2 2h2v1h-2z" + "M3 3h1v1h-1z" + "M2 4h1v1h-1z" + "M4 4h1v1h-1z",
    );
  });

  it("켜진 칸이 없으면 빈 path다", () => {
    expect(qrPath(modules(["..", ".."]))).toBe("");
  });

  it("초대 링크를 QR로 만들면 세 모서리에 찾기 무늬가 있다", () => {
    const code = makeQr("https://tripcanvas.example/join/AbCdEf123456");
    // 버전 1(21칸)보다 크고, 칸 수는 4n+17이다.
    expect(code.size).toBeGreaterThanOrEqual(21);
    expect((code.size - 17) % 4).toBe(0);
    const last = code.size - 1;
    // 찾기 무늬는 7×7 테두리와 가운데 3×3이다. 테두리 바로 안쪽은 비었다.
    for (const [x, y] of [
      [0, 0],
      [last - 6, 0],
      [0, last - 6],
    ] as const) {
      expect(code.get(x, y)).toBe(true);
      expect(code.get(x + 6, y + 6)).toBe(true);
      expect(code.get(x + 1, y + 1)).toBe(false);
      expect(code.get(x + 3, y + 3)).toBe(true);
    }
    expect(qrPath(code)).toMatch(/^M4 4h7v1h-7z/);
  });
});
