// 초대 링크의 QR 코드(결정 0107). 브라우저에서 만들고 링크를 바깥으로 보내지 않는다.

import { correction, generate } from "lean-qr/nano";

/** QR 코드 둘레에 비워 두는 칸 수. 표준이 권하는 값이다 */
export const QR_QUIET = 4;

/** 칸 수와 칸마다 켜짐. lean-qr의 결과와 같은 모양이다 */
export interface QrModules {
  readonly size: number;
  get(x: number, y: number): boolean;
}

/** 글을 QR 코드로 만든다. 고침 수준은 M이다(화면에 띄워 찍기에 충분하다) */
export function makeQr(text: string): QrModules {
  return generate(text, { minCorrectionLevel: correction.M });
}

/**
 * 켜진 칸을 줄마다 가로로 이어 SVG path 하나로 만든다.
 * 좌표는 칸 단위이고, 둘레의 빈칸(`quiet`)만큼 밀어 둔다. viewBox는 `size + quiet * 2`다.
 */
export function qrPath(code: QrModules, quiet: number = QR_QUIET): string {
  const parts: string[] = [];
  for (let y = 0; y < code.size; y++) {
    let x = 0;
    while (x < code.size) {
      if (!code.get(x, y)) {
        x++;
        continue;
      }
      const start = x;
      while (x < code.size && code.get(x, y)) {
        x++;
      }
      const run = x - start;
      parts.push(`M${start + quiet} ${y + quiet}h${run}v1h-${run}z`);
    }
  }
  return parts.join("");
}
