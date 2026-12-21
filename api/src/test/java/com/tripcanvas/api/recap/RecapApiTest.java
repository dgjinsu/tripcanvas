package com.tripcanvas.api.recap;

import static com.tripcanvas.api.TestSupport.body;
import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.invite.InviteRole;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * 여행 기록 공유(결정 0082). 만든 사람의 세션으로 올리고 끄고, 링크로 로그인 없이 본다.
 *
 * <p>보안 검토의 세 가지를 직접 시험한다: 만든 사람만 켜고 끄는지, 끈 뒤에 기록과 사진이 바로 막히는지,
 * 사진 주소를 짐작해도 고르지 않은 사진은 받을 수 없는지. 다른 사람의 세션과 참여자 토큰은 {@code AccessMatrixTest}가 본다.
 */
@ApiIntegrationTest
class RecapApiTest {

    private static final String ONE_DAY = """
            {"days": [{"number": 1, "stops": [{"name": "해운대"}]}]}""";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    TestTrips trips;

    long owner;
    UUID tripId;
    String ownerToken;

    @BeforeEach
    void createTrip() {
        owner = newKakaoId();
        MvcTestResult created = mvc.post().uri("/api/trips")
                .with(kakaoLogin(owner, "진수"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "부산 2박 3일", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                        """)
                .exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        tripId = readUuid(created, "$.trip.id");
        ownerToken = read(created, "$.participantToken");
    }

    @Test
    @DisplayName("올리기 전에는 꺼져 있다. 올리면 43자 링크가 생기고 누구나 로그인 없이 본다. 제목과 기간은 여행의 값이다")
    void publishAndView() {
        assertThat(state()).bodyJson().isStrictlyEqualTo("""
                {"token": null, "updatedAt": null, "photoIds": []}""");

        MvcTestResult published = publish("""
                {"days": [
                  {"number": 1, "stops": [
                    {"name": " 해운대 ", "visit": "10:30", "memo": "바다", "lat": 35.1587, "lng": 129.1604},
                    {"name": "돼지국밥", "kakaoPlaceId": "12345", "visit": "  ", "memo": null}
                  ], "night": {"name": "파도호텔", "lat": 35.16, "lng": 129.16}},
                  {"number": 3, "stops": [{"name": "부산역"}]}
                ]}""");

        assertThat(published).hasStatusOk();
        String token = read(published, "$.token");
        assertThat(token).hasSize(43).matches("[A-Za-z0-9_-]+");
        MvcTestResult viewed = view(token);
        assertThat(viewed).hasStatusOk().bodyJson().isLenientlyEqualTo("""
                {"title": "부산 2박 3일", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산",
                 "country": "KR", "people": null,
                 "days": [
                  {"number": 1, "stops": [
                    {"name": "해운대", "visit": "10:30", "memo": "바다", "kakaoPlaceId": null,
                     "lat": 35.1587, "lng": 129.1604, "photoIds": []},
                    {"name": "돼지국밥", "visit": null, "memo": null, "kakaoPlaceId": "12345",
                     "lat": null, "lng": null, "photoIds": []}
                  ], "night": {"name": "파도호텔", "kakaoPlaceId": null, "lat": 35.16, "lng": 129.16}},
                  {"number": 3, "stops": [{"name": "부산역"}], "night": null}
                 ]}""");
        assertThat(viewed.getResponse().getHeader("Cache-Control")).isEqualTo("no-store");
        assertThat(viewed.getResponse().getHeader("X-Robots-Tag")).contains("noindex");
        assertThat(viewed.getResponse().getCookies()).noneMatch(cookie -> cookie.getName().equals("JSESSIONID"));
        assertThat(read(state(), "$.token")).isEqualTo(token);
    }

    @Test
    @DisplayName("다시 올리면 링크는 그대로이고 내용만 바뀐다. 여행 제목을 바꾸면 기록도 바뀐다")
    void republishKeepsToken() {
        String token = read(publish(ONE_DAY), "$.token");

        String again = read(publish("""
                {"days": [{"number": 2, "stops": [{"name": "감천문화마을"}]}], "people": ["진수", " 민지 "]}"""),
                "$.token");
        jdbc.update("update trip set title = '부산 여행' where id = ?", tripId);

        assertThat(again).isEqualTo(token);
        assertThat(view(token)).hasStatusOk().bodyJson().isLenientlyEqualTo("""
                {"title": "부산 여행", "people": ["진수", "민지"],
                 "days": [{"number": 2, "stops": [{"name": "감천문화마을"}]}]}""");
    }

    @Test
    @DisplayName("끄면 그 순간부터 기록과 사진이 404다. 다시 켜면 새 링크이고 옛 링크는 계속 404다")
    void closeBlocksAtOnce() {
        UUID photo = upload();
        String token = read(publish(withPhotos(photo)), "$.token");
        assertThat(view(token)).hasStatusOk();
        assertThat(photo(token, photo)).hasStatusOk();

        assertThat(mvc.delete().uri("/api/trips/{id}/recap", tripId).with(kakaoLogin(owner, "진수")).with(xsrf()))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(view(token)).hasStatus(HttpStatus.NOT_FOUND).bodyJson().extractingPath("$.code")
                .isEqualTo("NOT_FOUND");
        assertThat(photo(token, photo)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(state()).bodyJson().isStrictlyEqualTo("""
                {"token": null, "updatedAt": null, "photoIds": []}""");
        assertThat(jdbc.queryForObject("select count(*) from trip_recap_photo where trip_id = ?", Integer.class,
                tripId)).isZero();

        String renewed = read(publish(ONE_DAY), "$.token");
        assertThat(renewed).isNotEqualTo(token);
        assertThat(view(token)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(view(renewed)).hasStatusOk();
    }

    @Test
    @DisplayName("사진은 기록에 고른 것만 토큰으로 받는다. 같은 여행의 다른 사진과 없는 사진은 404다")
    void onlyPickedPhotos() {
        UUID picked = upload();
        UUID notPicked = upload();
        String token = read(publish(withPhotos(picked)), "$.token");

        MvcTestResult result = photo(token, picked);
        assertThat(result).hasStatusOk().hasContentType("image/jpeg");
        assertThat(result.getResponse().getHeader("Cache-Control")).isEqualTo("no-store");
        assertThat(result.getResponse().getHeader("Content-Security-Policy")).contains("sandbox");
        assertThat(result.getResponse().getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(result.getResponse().getHeader("X-Robots-Tag")).contains("noindex");
        assertThat(read(state(), "$.photoIds[0]")).isEqualTo(picked.toString());

        assertThat(photo(token, notPicked)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(photo(token, UUID.randomUUID())).hasStatus(HttpStatus.NOT_FOUND);
        // 여행 사진 주소는 여전히 참여자 토큰이 있어야 한다.
        assertThat(mvc.get().uri("/api/trips/{id}/photos/{photoId}", tripId, picked))
                .hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    @DisplayName("다른 여행의 기록 토큰으로는 이 여행의 사진을 받지 못한다")
    void photoOfOtherRecap() {
        UUID mine = upload();
        publish(withPhotos(mine));

        long other = newKakaoId();
        UUID otherTrip = readUuid(mvc.post().uri("/api/trips").with(kakaoLogin(other, "남")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"title": "남의 여행", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                        """).exchange(), "$.trip.id");
        String otherToken = read(mvc.put().uri("/api/trips/{id}/recap", otherTrip).with(kakaoLogin(other, "남"))
                .with(xsrf()).contentType(MediaType.APPLICATION_JSON).content(ONE_DAY).exchange(), "$.token");

        assertThat(photo(otherToken, mine)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    @DisplayName("다른 여행의 사진, 13장 넘는 사진, 기간 밖의 Day, 겹친 Day, 반쪽 위치, NUL은 400이고 아무것도 바뀌지 않는다")
    void validation() {
        UUID otherTripPhoto = uploadTo(trips.newMember(InviteRole.EDIT));
        List<String> bad = List.of(
                withPhotos(otherTripPhoto),
                withPhotos(thirteen()),
                """
                {"days": [{"number": 4, "stops": [{"name": "해운대"}]}]}""",
                """
                {"days": [{"number": 1, "stops": []}, {"number": 1, "stops": []}]}""",
                """
                {"days": [{"number": 1, "stops": [{"name": "해운대", "lat": 35.1}]}]}""",
                """
                {"days": [{"number": 1, "stops": [{"name": "해운대", "lat": 95, "lng": 129}]}]}""",
                """
                {"days": [{"number": 1, "stops": [{"name": "해\\u0000운대"}]}]}""",
                """
                {"days": [{"number": 1, "stops": [{"name": "해운대", "kakaoPlaceId": "javascript:1"}]}]}""",
                """
                {"days": []}""");

        for (String body : bad) {
            assertThat(publish(body)).as(body).hasStatus(HttpStatus.BAD_REQUEST).bodyJson()
                    .extractingPath("$.code").isEqualTo("VALIDATION");
        }
        assertThat(state()).bodyJson().extractingPath("$.token").isNull();
    }

    @Test
    @DisplayName("모르는 필드(표, 투표 등)는 저장하지 않는다")
    void unknownFieldsAreDropped() {
        String token = read(publish("""
                {"days": [{"number": 1, "stops": [{"name": "해운대", "votes": 3}]}], "ledger": [1]}"""), "$.token");

        String stored = jdbc.queryForObject("select summary::text from trip_recap where trip_id = ?", String.class,
                tripId);
        assertThat(stored).doesNotContain("votes").doesNotContain("ledger");
        assertThat(body(view(token))).doesNotContain("votes");
    }

    @Test
    @DisplayName("토큰 꼴이 아니거나 없는 토큰은 404다. 여행을 지우면 기록도 사라진다")
    void unknownTokenAndDeletedTrip() {
        assertThat(view("short")).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(view("A".repeat(43))).hasStatus(HttpStatus.NOT_FOUND);

        String token = read(publish(ONE_DAY), "$.token");
        assertThat(mvc.delete().uri("/api/trips/{id}", tripId).with(kakaoLogin(owner, "진수")).with(xsrf()))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(view(token)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    @DisplayName("기록 보기는 주소마다 120번까지이고 넘으면 429다. 없는 토큰으로 짐작해도 센다")
    void rateLimited() {
        String address = "198.51.100.82";
        for (int i = 0; i < 120; i++) {
            assertThat(mvc.get().uri("/api/recaps/{token}", "B".repeat(43))
                    .with(request -> {
                        request.setRemoteAddr(address);
                        return request;
                    })).hasStatus(HttpStatus.NOT_FOUND);
        }
        MvcTestResult blocked = mvc.get().uri("/api/recaps/{token}", "B".repeat(43))
                .with(request -> {
                    request.setRemoteAddr(address);
                    return request;
                }).exchange();
        assertThat(blocked).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(blocked.getResponse().getHeader("Retry-After")).isNotBlank();
    }

    private MvcTestResult state() {
        return mvc.get().uri("/api/trips/{id}/recap", tripId).with(kakaoLogin(owner, "진수")).exchange();
    }

    private MvcTestResult publish(String body) {
        return mvc.put().uri("/api/trips/{id}/recap", tripId)
                .with(kakaoLogin(owner, "진수"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .exchange();
    }

    private MvcTestResult view(String token) {
        return mvc.get().uri("/api/recaps/{token}", token).exchange();
    }

    private MvcTestResult photo(String token, UUID photoId) {
        return mvc.get().uri("/api/recaps/{token}/photos/{photoId}", token, photoId).exchange();
    }

    private static String withPhotos(UUID... photoIds) {
        String ids = List.of(photoIds).stream().map(id -> "\"" + id + "\"").collect(Collectors.joining(", "));
        return """
                {"days": [{"number": 1, "stops": [{"name": "해운대", "photoIds": [%s]}]}]}""".formatted(ids);
    }

    private static UUID[] thirteen() {
        List<UUID> ids = new ArrayList<>();
        for (int i = 0; i < 13; i++) {
            ids.add(UUID.randomUUID());
        }
        return ids.toArray(UUID[]::new);
    }

    private UUID upload() {
        return uploadTo(new TestTrips.Member(tripId, null, ownerToken));
    }

    private UUID uploadTo(TestTrips.Member member) {
        byte[] jpeg = new byte[1024];
        jpeg[0] = (byte) 0xFF;
        jpeg[1] = (byte) 0xD8;
        jpeg[2] = (byte) 0xFF;
        jpeg[3] = (byte) 0xE0;
        MvcTestResult uploaded = mvc.post().uri("/api/trips/{id}/photos", member.tripId())
                .header("Authorization", "Bearer " + member.token())
                .contentType("image/jpeg")
                .content(jpeg)
                .exchange();
        assertThat(uploaded).hasStatus(HttpStatus.CREATED);
        return readUuid(uploaded, "$.id");
    }
}
