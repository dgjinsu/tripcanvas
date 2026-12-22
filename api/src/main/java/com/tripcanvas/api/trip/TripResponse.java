package com.tripcanvas.api.trip;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/**
 * 여행 응답. {@code { "id", "title", "startDate", "endDate", "region", "country", "timeZone", "archivedAt" }}
 * {@code timeZone}은 여행 설정에서 고른 시간대다. 고르지 않았으면 {@code null}이다(결정 0095).
 * {@code archivedAt}은 만든 사람이 보관한 시각이다. 보관하지 않았으면 필드가 없다(결정 0108).
 */
public record TripResponse(UUID id, String title, LocalDate startDate, LocalDate endDate, String region,
        String country, String timeZone, @JsonInclude(JsonInclude.Include.NON_NULL) Instant archivedAt) {

    public static TripResponse of(Trip trip) {
        return new TripResponse(trip.getId(), trip.getTitle(), trip.getStartDate(), trip.getEndDate(),
                trip.getRegion(), trip.getCountry(), trip.getTimeZone(), trip.getArchivedAt());
    }
}
