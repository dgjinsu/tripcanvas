package com.tripcanvas.api.extract;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 모든 사람을 합쳐 하루에 Anthropic을 부르는 횟수를 센다(결정 0081). 사람마다의 제한(결정 0045) 위에 하나 더 두는 상한이다.
 *
 * <p>메모리에 센다. 서버를 다시 띄우면 그날 몫이 다시 찬다. 돈을 끝까지 막는 것은 Anthropic 콘솔의 지출 한도다.
 */
@Component
class PlaceExtractDailyLimit {

    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    private final int dailyLimit;
    private final Clock clock;
    private LocalDate day;
    private int calls;

    @Autowired
    PlaceExtractDailyLimit(PlaceExtractProperties properties) {
        this(properties.dailyLimit(), Clock.system(SEOUL));
    }

    PlaceExtractDailyLimit(int dailyLimit, Clock clock) {
        this.dailyLimit = dailyLimit;
        this.clock = clock.withZone(SEOUL);
    }

    /**
     * 부르기 바로 전에 한 번을 쓴다. 오늘 몫이 없으면 429 {@code AI_QUOTA_EXCEEDED}다.
     * 실패해도 돌려놓지 않는다. Anthropic이 그 호출에 요금을 매겼는지 알 수 없다.
     */
    synchronized void spend() {
        LocalDate today = LocalDate.now(clock);
        if (!today.equals(day)) {
            day = today;
            calls = 0;
        }
        if (calls >= dailyLimit) {
            throw new ApiException(ErrorCode.AI_QUOTA_EXCEEDED,
                    "오늘 쓸 수 있는 AI 장소 뽑기를 다 썼다. 한국 시각으로 자정이 지나면 다시 쓸 수 있다.");
        }
        calls++;
    }
}
