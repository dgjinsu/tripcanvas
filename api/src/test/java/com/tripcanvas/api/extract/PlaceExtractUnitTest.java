package com.tripcanvas.api.extract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

/** AI 장소 뽑기에서 서버를 띄우지 않고 볼 수 있는 것(결정 0081). */
class PlaceExtractUnitTest {

    // --- 이름 거르기 ---

    @Test
    @DisplayName("글에 그대로 있는 이름만 남긴다. 공백과 영어 대소문자는 가리지 않는다")
    void keepsNamesFoundInText() {
        List<String> names = ExtractedNames.clean(
                Arrays.asList("성심당", "성심당 본점", "Blue  Bottle", "지어낸 곳", null, "   "),
                "대전 가면 성심당\n가고, blue bottle 커피");

        assertThat(names).containsExactly("성심당", "Blue Bottle");
    }

    @Test
    @DisplayName("줄바꿈과 보이지 않는 글자를 공백으로 바꾸고, 같은 이름은 처음 것만 남긴다")
    void tidiesAndDeduplicates() {
        List<String> names = ExtractedNames.clean(
                List.of("국제\n시장", "국제​시장", "국제 시장", "  국제 시장 "), "국제 시장 가자");

        assertThat(names).containsExactly("국제 시장");
    }

    @Test
    @DisplayName("50자를 넘는 이름은 버리고, 20개까지만 준다")
    void limitsLengthAndCount() {
        List<String> raw = new ArrayList<>();
        StringBuilder text = new StringBuilder("가".repeat(51)).append(' ');
        raw.add("가".repeat(51));
        for (int i = 0; i < 30; i++) {
            raw.add("장소" + i + "번");
            text.append("장소").append(i).append("번 ");
        }

        List<String> names = ExtractedNames.clean(raw, text.toString());

        assertThat(names).hasSize(ExtractedNames.MAX_NAMES).first().isEqualTo("장소0번");
        assertThat(names).last().isEqualTo("장소19번");
    }

    // --- 키가 없을 때 ---

    @Test
    @DisplayName("키가 없으면 꺼져 있고, 부르려 하면 503 AI_DISABLED다")
    void disabledWithoutKey() {
        ClaudePlaceExtractor extractor = new ClaudePlaceExtractor(properties(" "), JsonMapper.builder().build(),
                new SimpleMeterRegistry());

        assertThat(extractor.enabled()).isFalse();
        assertThatThrownBy(() -> extractor.extract("국제시장"))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.AI_DISABLED));
    }

    @Test
    @DisplayName("설정을 문자열로 바꿔도 키가 나오지 않는다")
    void hidesKey() {
        assertThat(properties("sk-ant-secret").toString()).doesNotContain("sk-ant-secret").contains("enabled=true");
    }

    // --- 서버 전체의 하루 상한 ---

    @Test
    @DisplayName("하루 상한을 넘으면 429 AI_QUOTA_EXCEEDED이고, 한국 시각 자정이 지나면 다시 찬다")
    void dailyLimit() {
        // 2031-03-01 23:59 KST
        AtomicReference<Instant> now = new AtomicReference<>(Instant.parse("2031-03-01T14:59:00Z"));
        PlaceExtractDailyLimit limit = new PlaceExtractDailyLimit(2, new MovingClock(now, ZoneOffset.UTC).clock());

        limit.spend();
        limit.spend();
        assertThatThrownBy(limit::spend).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.code()).isEqualTo(ErrorCode.AI_QUOTA_EXCEEDED));

        now.set(now.get().plus(Duration.ofMinutes(1)));
        limit.spend();
        limit.spend();
        assertThatThrownBy(limit::spend).isInstanceOf(ApiException.class);
    }

    /** 손으로 돌리는 시계. */
    private record MovingClock(AtomicReference<Instant> now, ZoneId zone) {

        Clock clock() {
            return new Clock() {
                @Override
                public ZoneId getZone() {
                    return zone;
                }

                @Override
                public Clock withZone(ZoneId other) {
                    return new MovingClock(now, other).clock();
                }

                @Override
                public Instant instant() {
                    return now.get();
                }
            };
        }
    }

    private static PlaceExtractProperties properties(String apiKey) {
        return new PlaceExtractProperties(apiKey, "claude-haiku-5-5", URI.create("http://127.0.0.1:9"),
                Duration.ofSeconds(1), 10);
    }
}
