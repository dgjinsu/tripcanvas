package com.tripcanvas.api.recap;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * 여행 기록(결정 0082)의 요청과 응답 모양(docs/architecture.md 'API > 여행 기록').
 *
 * <p>기록의 내용은 브라우저가 여행 문서로 만든다. API 서버는 Yjs 문서를 읽지 않는다. 여기서는 모양과 길이만 본다.
 * 카카오에서 받은 이름, 주소, 좌표는 넣지 않는다(결정 0007). 화면이 사람이 쓴 이름과 찾은 말, 찍은 좌표, 장소 id만 보낸다.
 */
public final class RecapDtos {

    /** PostgreSQL의 text와 jsonb는 U+0000을 담지 못한다. */
    private static final String NO_NUL = "[^\\x00]*";

    private RecapDtos() {
    }

    /**
     * 기록의 내용. {@code PUT /api/trips/{id}/recap} 요청이고, 그대로 저장한다.
     *
     * @param days 갈 곳이 있는 Day만. Day 번호 차례다
     * @param people 참여자 이름. 만든 사람이 넣기로 했을 때만 있다. 아니면 {@code null}이다
     */
    public record RecapContent(
            @NotNull(message = "Day가 없다.") @Size(min = 1, max = 30, message = "Day는 1~30개다.")
            List<@NotNull @Valid Day> days,
            @Size(max = 10, message = "이름은 10개까지다.")
            List<@NotBlank(message = "이름이 비었다.") @Size(max = 30, message = "이름은 30자까지다.")
                    @Pattern(regexp = NO_NUL, message = "쓸 수 없는 글자가 있다.") String> people) {

        public RecapContent {
            people = people == null ? null : people.stream().map(name -> name == null ? null : name.strip()).toList();
        }
    }

    /**
     * Day 하나.
     *
     * @param number Day 번호. 날짜는 여행의 시작 날짜로 센다
     * @param stops 간 곳. 차례대로다
     * @param night 그날 밤 묵은 곳. 없으면 {@code null}이다
     */
    public record Day(
            @Min(value = 1, message = "Day 번호는 1~30이다.") @Max(value = 30, message = "Day 번호는 1~30이다.")
            int number,
            @NotNull(message = "간 곳이 없다.") @Size(max = 60, message = "하루에 60곳까지다.")
            List<@NotNull @Valid Stop> stops,
            @Valid Place night) {
    }

    /**
     * 간 곳 하나.
     *
     * @param name 사람이 쓴 이름. 없으면 사람이 찾은 말이다
     * @param visit 사람이 적은 방문 시각. "08:30", "다음 날 00:40"
     * @param memo 한 줄 메모
     * @param kakaoPlaceId 카카오 장소 id. 카카오맵 링크를 만든다
     * @param lat 사람이 지도에 찍은 위도. 카카오 핀이면 {@code null}이다
     * @param lng 사람이 지도에 찍은 경도
     * @param photoIds 이 곳의 핀 페이지에서 고른 사진
     */
    public record Stop(
            @NotBlank(message = "이름이 비었다.") @Size(max = 100, message = "이름은 100자까지다.")
            @Pattern(regexp = NO_NUL, message = "쓸 수 없는 글자가 있다.") String name,
            @Size(max = 20, message = "방문 시각은 20자까지다.")
            @Pattern(regexp = NO_NUL, message = "쓸 수 없는 글자가 있다.") String visit,
            @Size(max = 500, message = "메모는 500자까지다.")
            @Pattern(regexp = NO_NUL, message = "쓸 수 없는 글자가 있다.") String memo,
            @Pattern(regexp = "[0-9]{1,20}", message = "카카오 장소 id는 숫자다.") String kakaoPlaceId,
            Double lat,
            Double lng,
            @Size(max = RecapService.MAX_PHOTOS, message = "사진은 12장까지다.") List<@NotNull UUID> photoIds) {

        public Stop {
            name = name == null ? null : name.strip();
            visit = blankToNull(visit);
            memo = blankToNull(memo);
            photoIds = photoIds == null ? List.of() : photoIds;
        }
    }

    /** 묵은 곳. 이름과 위치의 규칙은 {@link Stop}과 같다. */
    public record Place(
            @NotBlank(message = "이름이 비었다.") @Size(max = 100, message = "이름은 100자까지다.")
            @Pattern(regexp = NO_NUL, message = "쓸 수 없는 글자가 있다.") String name,
            @Pattern(regexp = "[0-9]{1,20}", message = "카카오 장소 id는 숫자다.") String kakaoPlaceId,
            Double lat,
            Double lng) {

        public Place {
            name = name == null ? null : name.strip();
        }
    }

    /**
     * 만든 사람이 보는 기록의 상태. {@code GET}, {@code PUT /api/trips/{id}/recap} 응답.
     *
     * @param token 링크의 토큰. 꺼져 있으면 {@code null}이다
     * @param updatedAt 마지막으로 올린 때. 꺼져 있으면 {@code null}이다
     * @param photoIds 올린 기록에 고른 사진. 꺼져 있으면 비었다
     */
    public record RecapState(String token, Instant updatedAt, List<UUID> photoIds) {

        static final RecapState OFF = new RecapState(null, null, List.of());
    }

    /** 로그인 없이 보는 기록. {@code GET /api/recaps/{token}} 응답. 제목과 기간은 지금의 여행 값이다. */
    public record PublicRecap(String title, LocalDate startDate, LocalDate endDate, String region, String country,
            List<Day> days, List<String> people, Instant updatedAt) {
    }

    private static String blankToNull(String value) {
        if (value == null) {
            return null;
        }
        String stripped = value.strip();
        return stripped.isEmpty() ? null : stripped;
    }
}
