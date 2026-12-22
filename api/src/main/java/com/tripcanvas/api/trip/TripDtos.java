package com.tripcanvas.api.trip;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.time.LocalDate;
import com.tripcanvas.api.participant.ParticipantResponse;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

/** {@code /api/trips}의 요청과 응답 모양(docs/architecture.md 'API > M2'). */
public final class TripDtos {

    /** 기간은 Day 탭 수다. 시작일과 끝 날짜를 모두 센다. */
    public static final int MAX_DAYS = 30;

    /** PostgreSQL의 text는 U+0000을 담지 못한다. 그대로 두면 저장할 때 500이 난다. */
    private static final String NO_NUL = "[^\\x00]*";

    private TripDtos() {
    }

    /** {@code POST /api/trips}와 {@code PUT /api/trips/{id}} 요청. 앞뒤 공백을 지운 뒤 길이를 본다. */
    public record TripRequest(
            @NotBlank(message = "1~100자로 쓴다.") @Size(max = 100, message = "1~100자로 쓴다.")
            @Pattern(regexp = NO_NUL, message = "쓸 수 없는 글자가 있다.") String title,
            @NotNull(message = "시작 날짜가 없다.") LocalDate startDate,
            @NotNull(message = "끝 날짜가 없다.") LocalDate endDate,
            @NotBlank(message = "1~50자로 쓴다.") @Size(max = 50, message = "1~50자로 쓴다.")
            @Pattern(regexp = NO_NUL, message = "쓸 수 없는 글자가 있다.") String region,
            String country,
            String timeZone) {

        public TripRequest {
            title = title == null ? null : title.strip();
            region = region == null ? null : region.strip();
            // 빈 글은 고르지 않은 것이다. 보내지 않은 것과 같다.
            timeZone = timeZone == null || timeZone.isBlank() ? null : timeZone;
        }

        /** 시간대는 선택이다. 보내면 IANA 시간대 이름이다(결정 0095). */
        @AssertTrue(message = "시간대는 IANA 시간대 이름이다.")
        public boolean isTimeZoneKnown() {
            return timeZone == null || TimeZones.isKnown(timeZone);
        }

        /** 나라는 선택이다. 보내면 ISO 3166-1 alpha-2 대문자 두 글자다(결정 0088). */
        @AssertTrue(message = "나라는 ISO 3166-1 alpha-2 대문자 두 글자다.")
        public boolean isCountryKnown() {
            return country == null || Countries.isKnown(country);
        }

        @AssertTrue(message = "끝 날짜는 시작 날짜보다 빠를 수 없다.")
        public boolean isEndNotBeforeStart() {
            return startDate == null || endDate == null || !endDate.isBefore(startDate);
        }

        @AssertTrue(message = "기간은 최대 30일이다.")
        public boolean isWithinMaxDays() {
            return startDate == null || endDate == null || endDate.isBefore(startDate)
                    || ChronoUnit.DAYS.between(startDate, endDate) + 1 <= MAX_DAYS;
        }
    }

    /** {@code POST /api/trips} 응답. */
    public record CreateTripResponse(TripResponse trip, String participantToken) {
    }

    /**
     * {@code GET /api/trips}의 한 줄. 여행의 필드, 장소 수, 참여자(들어온 순서).
     * 보관한 여행이면 {@code archivedAt}이 있다. 보관하지 않았으면 필드가 없다(결정 0108).
     */
    public record MyTrip(UUID id, String title, LocalDate startDate, LocalDate endDate, String region,
            String country, String timeZone, int pinCount, List<ParticipantResponse> participants,
            @JsonInclude(JsonInclude.Include.NON_NULL) Instant archivedAt) {

        static MyTrip of(Trip trip, int pinCount, List<ParticipantResponse> participants) {
            return new MyTrip(trip.getId(), trip.getTitle(), trip.getStartDate(), trip.getEndDate(),
                    trip.getRegion(), trip.getCountry(), trip.getTimeZone(), pinCount, participants,
                    trip.getArchivedAt());
        }
    }

    /** {@code POST /api/trips/{id}/token} 응답. */
    public record TokenResponse(String participantToken) {
    }

    /**
     * {@code GET /api/trips/{id}/invites}와 링크를 새로 만들거나 닫은 응답.
     * 권한마다 만료되지 않은 가장 최근 코드다. 닫았으면 {@code null}이다.
     */
    public record InviteCodesResponse(String edit, String view) {
    }

    /** {@code POST /api/trips/{id}/invites} 요청. {@code role}은 {@code EDIT}이나 {@code VIEW}다. */
    public record RenewInviteRequest(String role) {
    }
}
