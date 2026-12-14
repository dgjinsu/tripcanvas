package com.tripcanvas.api.trip;

import java.time.LocalDate;
import java.util.UUID;

/** 여행 응답. {@code { "id", "title", "startDate", "endDate", "region" }} */
public record TripResponse(UUID id, String title, LocalDate startDate, LocalDate endDate, String region) {

    public static TripResponse of(Trip trip) {
        return new TripResponse(trip.getId(), trip.getTitle(), trip.getStartDate(), trip.getEndDate(),
                trip.getRegion());
    }
}
