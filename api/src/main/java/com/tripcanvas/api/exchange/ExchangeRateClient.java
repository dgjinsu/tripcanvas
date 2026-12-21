package com.tripcanvas.api.exchange;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

/**
 * 가계부의 오늘 기준 환율(결정 0094). Frankfurter의 {@code GET /v2/rate/{통화}/KRW}를 대신 부른다.
 *
 * <ul>
 *   <li>키가 없다. 주소({@code tripcanvas.exchange-rate.base-url})가 비어 있으면 부르지 않고 502다.
 *   <li>보내는 것은 통화 코드뿐이다. 누가, 어느 여행에서 부르는지는 보내지 않는다.
 *   <li>받은 값은 통화마다 메모리에 {@code cache-ttl}만큼 둔다. 실패와 모르는 통화는 두지 않는다.
 *   <li>Frankfurter가 404나 422로 답하면 모르는 통화라서 404 {@code NOT_FOUND}다.
 *   <li>그 밖의 실패, 시간 초과, 약속과 다른 응답은 502 {@code EXCHANGE_RATE_UNAVAILABLE}이다.
 *   <li>응답 본문은 로그에 남기지 않는다. 상태 코드나 예외 종류만 남긴다.
 * </ul>
 */
@Component
class ExchangeRateClient {

    static final String KRW = "KRW";
    /** 받는 환율의 범위. 화면이 문서에 쓰는 범위(web/src/collab/money.ts의 RATE_MIN, RATE_MAX)와 같다. */
    static final BigDecimal RATE_MIN = new BigDecimal("0.000001");
    static final BigDecimal RATE_MAX = new BigDecimal("100000");
    /** 서버를 나눠 쓰는 다른 사람에게 누가 부르는지 알린다. 사람이나 여행은 담지 않는다. */
    static final String USER_AGENT = "tripcanvas-trip-planner";

    private static final Pattern DATE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");
    private static final Logger log = LoggerFactory.getLogger(ExchangeRateClient.class);

    private final ExchangeRateProperties properties;
    private final Clock clock;
    private final RestClient rest;
    private final Map<String, Kept> kept = new ConcurrentHashMap<>();

    @Autowired
    ExchangeRateClient(ExchangeRateProperties properties) {
        this(properties, Clock.systemUTC());
    }

    ExchangeRateClient(ExchangeRateProperties properties, Clock clock) {
        this.properties = properties;
        this.clock = clock;
        HttpClient http = HttpClient.newBuilder().connectTimeout(properties.timeout()).build();
        JdkClientHttpRequestFactory requests = new JdkClientHttpRequestFactory(http);
        requests.setReadTimeout(properties.timeout());
        this.rest = RestClient.builder()
                .requestFactory(requests)
                .baseUrl(properties.enabled() ? properties.baseUrl() : "http://localhost")
                .defaultHeader(HttpHeaders.USER_AGENT, USER_AGENT)
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
                .build();
    }

    /** 그 통화 1단위가 몇 원인지. {@code currency}는 컨트롤러가 세 글자 대문자인지 본 값이다. */
    ExchangeRateResponse rate(String currency) {
        Instant now = clock.instant();
        Kept found = kept.get(currency);
        if (found != null && now.isBefore(found.at().plus(properties.cacheTtl()))) {
            return found.rate();
        }
        if (!properties.enabled()) {
            throw new ApiException(ErrorCode.EXCHANGE_RATE_UNAVAILABLE, "환율 불러오기가 꺼져 있다.");
        }
        ExchangeRateResponse rate = fetch(currency);
        kept.put(currency, new Kept(rate, now));
        return rate;
    }

    private ExchangeRateResponse fetch(String currency) {
        try {
            Body body = rest.get().uri("/v2/rate/{from}/{to}", currency, KRW).retrieve().body(Body.class);
            return check(currency, body);
        } catch (RestClientResponseException e) {
            int status = e.getStatusCode().value();
            if (status == 404 || status == 422) {
                throw new ApiException(ErrorCode.NOT_FOUND, "환율을 모르는 통화다.");
            }
            // 메시지에 응답 본문이 들어 있다. 상태 코드만 남긴다.
            log.warn("환율 {} 실패: 상태 {}", currency, status);
            throw unavailable();
        } catch (RestClientException | MalformedResponse e) {
            log.warn("환율 {} 실패: {}{}", currency, e.getClass().getSimpleName(),
                    e.getCause() == null ? "" : " (" + e.getCause().getClass().getSimpleName() + ")");
            throw unavailable();
        }
    }

    /** 약속한 통화, 범위, 날짜인지 본다. 소수 끝의 0은 지운다. */
    static ExchangeRateResponse check(String currency, Body body) {
        if (body == null || !currency.equals(body.base()) || !KRW.equals(body.quote()) || body.rate() == null
                || body.rate().compareTo(RATE_MIN) < 0 || body.rate().compareTo(RATE_MAX) > 0
                || body.date() == null || !DATE.matcher(body.date()).matches()) {
            throw new MalformedResponse();
        }
        // 1400.00이 지수 표기(1.4E+3)로 나가지 않게 글로 바꿨다가 다시 읽는다.
        BigDecimal rate = new BigDecimal(body.rate().stripTrailingZeros().toPlainString());
        return new ExchangeRateResponse(currency, rate, body.date());
    }

    private static ApiException unavailable() {
        return new ApiException(ErrorCode.EXCHANGE_RATE_UNAVAILABLE, "환율을 받지 못했다. 잠시 뒤 다시 부른다.");
    }

    private record Kept(ExchangeRateResponse rate, Instant at) {
    }

    /** Frankfurter v2의 응답. {@code {"date": "2026-12-21", "base": "JPY", "quote": "KRW", "rate": 8.3145}} */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Body(String date, String base, String quote, BigDecimal rate) {
    }

    private static final class MalformedResponse extends RuntimeException {
        MalformedResponse() {
            super(null, null, false, false);
        }
    }
}
