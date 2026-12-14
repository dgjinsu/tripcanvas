package com.tripcanvas.api.trip;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

/** {@code /api/trips}의 요청과 응답 모양(docs/architecture.md 'API > M2'). */
public final class TripDtos {

    /** 기간은 Day 탭 수다. 시작일과 끝 날짜를 모두 센다. */
    public static final int MAX_DAYS = 30;

    private TripDtos() {
    }

    /** {@code POST /api/trips} 요청. 앞뒤 공백을 지운 뒤 길이를 본다. */
    public record CreateTripRequest(
            @NotBlank(message = "1~100자로 쓴다.") @Size(max = 100, message = "1~100자로 쓴다.") String title,
            @NotNull(message = "시작 날짜가 없다.") LocalDate startDate,
            @NotNull(message = "끝 날짜가 없다.") LocalDate endDate,
            @NotBlank(message = "1~50자로 쓴다.") @Size(max = 50, message = "1~50자로 쓴다.") String region) {

        public CreateTripRequest {
            title = title == null ? null : title.strip();
            region = region == null ? null : region.strip();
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

    /** {@code GET /api/trips}의 한 줄. 여행의 필드와 장소 수. */
    public record MyTrip(UUID id, String title, LocalDate startDate, LocalDate endDate, String region,
            int pinCount) {

        static MyTrip of(Trip trip, int pinCount) {
            return new MyTrip(trip.getId(), trip.getTitle(), trip.getStartDate(), trip.getEndDate(),
                    trip.getRegion(), pinCount);
        }
    }

    /** {@code POST /api/trips/{id}/token} 응답. */
    public record TokenResponse(String participantToken) {
    }

    /** {@code GET /api/trips/{id}/invites} 응답. */
    public record InviteCodesResponse(String edit, String view) {
    }
}
