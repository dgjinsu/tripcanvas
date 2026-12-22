import { useLayoutEffect, useRef } from "react";
import { amountCaret, typedAmount } from "./ledgerViews";

/** 적는 동안 쉼표를 넣는 금액 칸. 휴대폰에서는 숫자 자판이 뜬다. 소수 자리가 있는 통화는 소수점 자판이다 */
export function AmountInput({
  decimals,
  value,
  onChange,
  ...rest
}: {
  id: string;
  /** 그 통화의 소수 자리. 0이면 소수점을 오류로 알린다 */
  decimals: number;
  value: string;
  onChange: (value: string) => void;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  /** 쉼표를 다시 넣은 뒤 커서를 둘 자리. 없으면 브라우저에 맡긴다 */
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current !== null) {
      input.current?.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
  });
  return (
    <input
      ref={input}
      className="input"
      data-field="amount"
      inputMode={decimals > 0 ? "decimal" : "numeric"}
      autoComplete="off"
      placeholder="0"
      maxLength={20}
      value={value}
      onChange={(event) => {
        const { value: typed, selectionStart } = event.target;
        const next = typedAmount(typed, decimals);
        if (next !== typed) {
          const after = typed.slice(selectionStart ?? typed.length);
          caret.current = amountCaret(next, after.replace(/\D/g, "").length);
        }
        onChange(next);
      }}
      {...rest}
    />
  );
}
