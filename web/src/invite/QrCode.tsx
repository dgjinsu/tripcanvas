import { useMemo } from "react";
import { makeQr, QR_QUIET, qrPath } from "./qrMatrix";

/** QR 코드 그림. 흰 바탕에 짙은 칸이다. 둘레에 빈칸을 둔다(결정 0107) */
export function QrCode({
  text,
  label,
  size,
}: {
  text: string;
  label: string;
  /** 한 변의 픽셀 */
  size: number;
}) {
  const { path, view } = useMemo(() => {
    const code = makeQr(text);
    return { path: qrPath(code), view: code.size + QR_QUIET * 2 };
  }, [text]);
  return (
    <svg
      className="qr-code"
      width={size}
      height={size}
      viewBox={`0 0 ${view} ${view}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label}
    >
      <rect width={view} height={view} fill="#fff" />
      <path d={path} fill="#1A1D23" />
    </svg>
  );
}
