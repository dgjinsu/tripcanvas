package com.tripcanvas.api.exchange;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import java.util.regex.Pattern;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 가계부의 오늘 기준 환율(결정 0094). Frankfurter를 대신 부른다.
 *
 * <p>참여자 토큰으로 부른다. 편집과 보기 권한 모두 된다. 토큰의 여행은 보지 않는다.
 * 환율은 카카오 값이 아니라서 화면이 문서에 쓴다. 서버는 저장하지 않고 메모리에 잠깐 둔다.
 */
@RestController
@RequestMapping("/api/exchange-rates")
@RateLimited(RateLimitGroup.EXCHANGE_RATES)
class ExchangeRateController {

    private static final Pattern CURRENCY = Pattern.compile("[A-Z]{3}");

    private final ExchangeRateClient client;

    ExchangeRateController(ExchangeRateClient client) {
        this.client = client;
    }

    @GetMapping("/{currency}")
    ExchangeRateResponse rate(@PathVariable String currency) {
        if (!CURRENCY.matcher(currency).matches()) {
            throw new ApiException(ErrorCode.VALIDATION, "currency: ISO 4217 세 글자 대문자다.");
        }
        if (ExchangeRateClient.KRW.equals(currency)) {
            throw new ApiException(ErrorCode.VALIDATION, "currency: 원은 환율이 없다.");
        }
        return client.rate(currency);
    }
}
