package com.tripcanvas.api.recap;

import com.tripcanvas.api.auth.KakaoAccount;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.InviteCodes;
import com.tripcanvas.api.photo.PhotoService;
import com.tripcanvas.api.recap.RecapDtos.Day;
import com.tripcanvas.api.recap.RecapDtos.PublicRecap;
import com.tripcanvas.api.recap.RecapDtos.RecapContent;
import com.tripcanvas.api.recap.RecapDtos.RecapState;
import com.tripcanvas.api.recap.RecapDtos.Stop;
import com.tripcanvas.api.trip.Trip;
import com.tripcanvas.api.trip.TripService;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.CacheControl;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * 여행 기록(결정 0082). 만든 사람이 세션으로 올리고 끄고, 링크를 가진 누구나 로그인 없이 본다.
 *
 * <ul>
 *   <li>여행마다 기록은 하나다. 다시 올리면 내용만 바뀌고 링크는 그대로다.
 *   <li>끄면 행을 지운다. 그 순간부터 기록과 사진이 404다. 다시 켜면 새 토큰이다.
 *   <li>사진은 기록에 고른 것만 기록의 토큰으로 내준다. 사진 id를 알아도 고르지 않은 사진은 404다.
 * </ul>
 *
 * <p>테이블은 엔티티 없이 SQL로 다룬다. 내용(jsonb)을 통째로 쓰고 읽기만 한다.
 */
@Service
public class RecapService {

    /** 기록 하나에 고를 수 있는 사진 수. */
    static final int MAX_PHOTOS = 12;

    /** 기록 하나에 넣을 수 있는 간 곳 수. 여행 문서의 핀 상한과 같다. */
    static final int MAX_STOPS = 300;

    /** 토큰은 무작위 32바이트의 base64url이라 이 꼴이 아니면 DB를 보지 않고 404다. */
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_-]{43}");

    /** 끄면 바로 막혀야 한다. 브라우저와 중간 캐시에 남기지 않는다. */
    static final CacheControl NO_STORE = CacheControl.noStore();

    private final TripService trips;
    private final PhotoService photos;
    private final JdbcClient jdbc;
    private final JsonMapper json;

    RecapService(TripService trips, PhotoService photos, JdbcClient jdbc, JsonMapper json) {
        this.trips = trips;
        this.photos = photos;
        this.jdbc = jdbc;
        this.json = json;
    }

    /** 내 여행의 기록 상태. 꺼져 있으면 토큰이 {@code null}이다. */
    @Transactional(readOnly = true)
    public RecapState state(KakaoAccount me, UUID tripId) {
        trips.ownedTrip(me, tripId);
        return currentState(tripId);
    }

    /**
     * 기록을 올린다. 꺼져 있었으면 새 토큰으로 켠다. 켜져 있으면 토큰은 두고 내용과 사진만 바꾼다.
     * 행을 넣거나 바꾸는 문장이 그 행을 잠가서, 같은 여행의 올리기와 끄기는 한 줄로 선다.
     */
    @Transactional
    public RecapState publish(KakaoAccount me, UUID tripId, RecapContent content) {
        Trip trip = trips.ownedTrip(me, tripId);
        List<UUID> photoIds = check(trip, content);
        jdbc.sql("""
                        insert into trip_recap (trip_id, token, summary) values (:trip, :token, cast(:summary as jsonb))
                        on conflict (trip_id) do update set summary = excluded.summary, updated_at = now()
                        """)
                .param("trip", tripId)
                .param("token", InviteCodes.generate())
                .param("summary", json.writeValueAsString(content))
                .update();
        jdbc.sql("delete from trip_recap_photo where trip_id = ?").param(tripId).update();
        for (int i = 0; i < photoIds.size(); i++) {
            jdbc.sql("insert into trip_recap_photo (trip_id, photo_id, position) values (?, ?, ?)")
                    .params(tripId, photoIds.get(i), i).update();
        }
        return currentState(tripId);
    }

    /** 기록을 끈다. 행과 고른 사진 목록을 지운다. 꺼져 있어도 같다. */
    @Transactional
    public void close(KakaoAccount me, UUID tripId) {
        trips.ownedTrip(me, tripId);
        jdbc.sql("delete from trip_recap where trip_id = ?").param(tripId).update();
    }

    /** 링크로 여는 기록. 없거나 꺼졌으면 404다. 어느 쪽인지 알려 주지 않는다. */
    @Transactional(readOnly = true)
    public PublicRecap view(String token) {
        requireTokenShape(token);
        return jdbc.sql("""
                        select r.summary::text as summary, r.updated_at, t.title, t.start_date, t.end_date, t.region,
                               t.country
                        from trip_recap r join trip t on t.id = r.trip_id
                        where r.token = ?
                        """)
                .param(token)
                .query((row, number) -> {
                    RecapContent content = json.readValue(row.getString("summary"), RecapContent.class);
                    return new PublicRecap(row.getString("title"), row.getObject("start_date", LocalDate.class),
                            row.getObject("end_date", LocalDate.class), row.getString("region"), row.getString("country"),
                            content.days(),
                            content.people(), row.getTimestamp("updated_at").toInstant());
                })
                .optional()
                .orElseThrow(RecapService::notFound);
    }

    /**
     * 기록에 고른 사진을 응답에 쓴다. 고르지 않은 사진, 다른 여행의 사진, 꺼진 기록은 모두 404다.
     * 저장소에서 읽는 동안 트랜잭션을 물고 있지 않는다.
     */
    public void sendPhoto(String token, UUID photoId, HttpServletResponse response) throws IOException {
        requireTokenShape(token);
        UUID tripId = jdbc.sql("""
                        select r.trip_id from trip_recap r
                        join trip_recap_photo p on p.trip_id = r.trip_id
                        where r.token = ? and p.photo_id = ?
                        """)
                .params(token, photoId)
                .query(UUID.class)
                .optional()
                .orElseThrow(RecapService::notFound);
        photos.send(tripId, photoId, NO_STORE, response);
    }

    private RecapState currentState(UUID tripId) {
        Optional<RecapState> state = jdbc.sql("select token, updated_at from trip_recap where trip_id = ?")
                .param(tripId)
                .query((row, number) -> new RecapState(row.getString("token"),
                        row.getTimestamp("updated_at").toInstant(), List.of()))
                .optional();
        if (state.isEmpty()) {
            return RecapState.OFF;
        }
        List<UUID> photoIds = jdbc.sql("select photo_id from trip_recap_photo where trip_id = ? order by position")
                .param(tripId).query(UUID.class).list();
        return new RecapState(state.get().token(), state.get().updatedAt(), photoIds);
    }

    /**
     * 모양 밖의 규칙을 본다. Day 번호가 여행 기간 안이고 겹치지 않는지, 위치가 맞는지, 사진이 이 여행의 것인지.
     * 고른 사진 id를 처음 나온 차례로 준다.
     */
    private List<UUID> check(Trip trip, RecapContent content) {
        long dayCount = ChronoUnit.DAYS.between(trip.getStartDate(), trip.getEndDate()) + 1;
        Set<Integer> numbers = new HashSet<>();
        Set<UUID> photoIds = new LinkedHashSet<>();
        int stops = 0;
        for (Day day : content.days()) {
            if (day.number() > dayCount) {
                throw validation("days: Day " + day.number() + "은 여행 기간 밖이다.");
            }
            if (!numbers.add(day.number())) {
                throw validation("days: Day " + day.number() + "이 두 번 있다.");
            }
            if (day.night() != null) {
                checkPosition(day.night().lat(), day.night().lng());
            }
            for (Stop stop : day.stops()) {
                checkPosition(stop.lat(), stop.lng());
                photoIds.addAll(stop.photoIds());
                stops++;
            }
        }
        if (stops > MAX_STOPS) {
            throw validation("days: 간 곳은 " + MAX_STOPS + "곳까지다.");
        }
        if (photoIds.size() > MAX_PHOTOS) {
            throw validation("photoIds: 사진은 " + MAX_PHOTOS + "장까지다.");
        }
        if (!photoIds.isEmpty()) {
            List<UUID> found = jdbc.sql("select id from photo where trip_id = :trip and id in (:ids)")
                    .param("trip", trip.getId())
                    .param("ids", List.copyOf(photoIds))
                    .query(UUID.class).list();
            if (found.size() != photoIds.size()) {
                throw validation("photoIds: 이 여행의 사진이 아닌 것이 있다.");
            }
        }
        return List.copyOf(photoIds);
    }

    private static void checkPosition(Double lat, Double lng) {
        if (lat == null && lng == null) {
            return;
        }
        if (lat == null || lng == null) {
            throw validation("lat, lng: 둘 다 보내거나 둘 다 뺀다.");
        }
        if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) {
            throw validation("lat, lng: 범위 밖이다.");
        }
    }

    private static void requireTokenShape(String token) {
        if (token == null || !TOKEN.matcher(token).matches()) {
            throw notFound();
        }
    }

    private static ApiException validation(String message) {
        return new ApiException(ErrorCode.VALIDATION, message);
    }

    private static ApiException notFound() {
        return new ApiException(ErrorCode.NOT_FOUND, "기록이 없거나 꺼졌다.");
    }
}
