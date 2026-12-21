package com.tripcanvas.api.exchange;

import java.math.BigDecimal;

/**
 * {@code GET /api/exchange-rates/{currency}}의 응답(결정 0094).
 *
 * @param currency ISO 4217 세 글자
 * @param rate 그 통화 1단위(1엔, 1달러)가 몇 원인지. 0.000001 이상 100,000 이하다
 * @param date 기준 날짜. {@code 2026-12-21} 꼴이다
 */
public record ExchangeRateResponse(String currency, BigDecimal rate, String date) {
}
