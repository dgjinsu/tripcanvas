import { describe, expect, it, vi } from "vitest";
import type { ExchangeRate } from "../api/endpoints";
import { createRateBook, RATE_KEEP_MS } from "./rateBook";

const yen: ExchangeRate = { currency: "JPY", rate: 8.3145, date: "2026-12-21" };

describe("환율 두기", () => {
  it("한 시간 동안 다시 부르지 않고, 받는 중이면 같은 약속을 쓴다", async () => {
    let time = 0;
    const fetchRate = vi.fn((currency: string) =>
      Promise.resolve({ ...yen, currency }),
    );
    const book = createRateBook(fetchRate, () => time);
    expect(book.peek("JPY")).toBeNull();
    const [a, b] = await Promise.all([book.get("JPY"), book.get("JPY")]);
    expect(a).toEqual(yen);
    expect(b).toEqual(yen);
    expect(fetchRate).toHaveBeenCalledTimes(1);
    expect(book.peek("JPY")).toEqual(yen);
    time = RATE_KEEP_MS - 1;
    await book.get("JPY");
    expect(fetchRate).toHaveBeenCalledTimes(1);
    time = RATE_KEEP_MS;
    expect(book.peek("JPY")).toBeNull();
    await book.get("JPY");
    expect(fetchRate).toHaveBeenCalledTimes(2);
  });

  it("실패와 틀린 값은 두지 않는다", async () => {
    const fetchRate = vi
      .fn<(currency: string) => Promise<ExchangeRate>>()
      .mockRejectedValueOnce(new Error("502"))
      .mockResolvedValueOnce({ ...yen, rate: 0 })
      .mockResolvedValueOnce({ ...yen, currency: "USD" })
      .mockResolvedValueOnce(yen);
    const book = createRateBook(fetchRate);
    await expect(book.get("JPY")).rejects.toThrow("502");
    await expect(book.get("JPY")).rejects.toThrow("약속과 다른 환율");
    await expect(book.get("JPY")).rejects.toThrow("약속과 다른 환율");
    expect(book.peek("JPY")).toBeNull();
    await expect(book.get("JPY")).resolves.toEqual(yen);
  });

  it("불러올 곳이 없으면 늘 실패한다", async () => {
    await expect(createRateBook(null).get("JPY")).rejects.toThrow();
  });
});
