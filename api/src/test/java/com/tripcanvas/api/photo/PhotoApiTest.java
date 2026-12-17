package com.tripcanvas.api.photo;

import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.verifiedClaims;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.auth.ParticipantTokens;
import com.tripcanvas.api.invite.InviteRole;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * {@code POST /api/trips/{id}/photos}, {@code GET /api/trips/{id}/photos/{photoId}}.
 *
 * <p>저장소는 RustFS 컨테이너다. 사진 한 장은 64KB, 여행 하나는 150KB까지로 줄여 시험한다({@link ApiIntegrationTest}).
 * 서버는 파일 앞 바이트만 보므로 앞머리만 맞춘 작은 파일을 쓴다.
 */
@ApiIntegrationTest
class PhotoApiTest {

    private static final int KB = 1024;

    @Autowired
    MockMvcTester mvc;

    @Autowired
    ParticipantTokens tokens;

    @Autowired
    TestTrips trips;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    PhotoStorage storage;

    private UUID tripId;
    private UUID ownerId;
    private String editToken;
    private String viewToken;

    @BeforeEach
    void setUp() {
        MvcTestResult created = mvc.post().uri("/api/trips")
                .with(kakaoLogin(newKakaoId(), "진수"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "사진 여행", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                        """)
                .exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        tripId = readUuid(created, "$.trip.id");
        editToken = read(created, "$.participantToken");
        ownerId = UUID.fromString(verifiedClaims(editToken).getSubject());
        viewToken = tokens.issue(ownerId, tripId, InviteRole.VIEW);
    }

    @Test
    @DisplayName("편집 권한으로 올리면 201이고, 같은 여행의 보기 권한도 그 사진을 받는다")
    void uploadAndView() {
        byte[] jpeg = jpeg(10 * KB);

        MvcTestResult uploaded = upload(editToken, tripId, jpeg, "image/jpeg");

        assertThat(uploaded).hasStatus(HttpStatus.CREATED);
        UUID photoId = readUuid(uploaded, "$.id");
        String url = "/api/trips/" + tripId + "/photos/" + photoId;
        assertThat(read(uploaded, "$.url")).isEqualTo(url);
        assertThat(uploaded.getResponse().getHeader("Location")).isEqualTo(url);
        assertThat(read(uploaded, "$.size")).isEqualTo(String.valueOf(10 * KB));
        assertThat(read(uploaded, "$.tripUsage")).isEqualTo(String.valueOf(10 * KB));
        assertThat(read(uploaded, "$.tripQuota")).isEqualTo(String.valueOf(150 * KB));

        Row row = jdbc.sql("select trip_id, uploaded_by, object_key, content_type, size_bytes from photo where id = ?")
                .param(photoId).query(Row.class).single();
        assertThat(row.tripId()).isEqualTo(tripId);
        assertThat(row.uploadedBy()).isEqualTo(ownerId);
        assertThat(row.objectKey()).startsWith("trips/" + tripId + "/").endsWith(".jpg");
        assertThat(row.contentType()).isEqualTo("image/jpeg");
        assertThat(row.sizeBytes()).isEqualTo(10 * KB);
        assertThat(PhotoFiles.read(storage, row.objectKey())).isEqualTo(jpeg);

        for (String token : List.of(editToken, viewToken)) {
            MvcTestResult viewed = mvc.get().uri(url).header("Authorization", "Bearer " + token).exchange();
            assertThat(viewed).hasStatus(HttpStatus.OK).hasContentType("image/jpeg");
            assertThat(viewed.getResponse().getContentAsByteArray()).isEqualTo(jpeg);
            assertThat(viewed.getResponse().getHeader("Cache-Control")).contains("private").contains("immutable");
            assertThat(viewed.getResponse().getHeader("Content-Security-Policy")).contains("sandbox");
            assertThat(viewed.getResponse().getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
        }
    }

    @Test
    @DisplayName("형식은 요청 머리글이 아니라 파일 앞 바이트로 정한다. PNG와 WebP도 받는다")
    void detectsTypeFromBytes() {
        MvcTestResult png = upload(editToken, tripId, png(KB), "application/octet-stream");
        MvcTestResult webp = upload(editToken, tripId, webp(KB), "image/jpeg");

        assertThat(png).hasStatus(HttpStatus.CREATED);
        assertThat(webp).hasStatus(HttpStatus.CREATED);
        assertThat(mvc.get().uri(read(png, "$.url")).header("Authorization", "Bearer " + viewToken).exchange())
                .hasStatus(HttpStatus.OK).hasContentType("image/png");
        assertThat(mvc.get().uri(read(webp, "$.url")).header("Authorization", "Bearer " + viewToken).exchange())
                .hasStatus(HttpStatus.OK).hasContentType("image/webp");
    }

    @Test
    @DisplayName("사진이 아니면 415 UNSUPPORTED_PHOTO이고 아무것도 남기지 않는다")
    void rejectsNonPhoto() {
        byte[] html = "<html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8);

        assertProblem(upload(editToken, tripId, html, "image/jpeg"), HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                "UNSUPPORTED_PHOTO");
        assertThat(photoCount()).isZero();
    }

    @Test
    @DisplayName("빈 본문은 400 VALIDATION")
    void rejectsEmpty() {
        assertProblem(upload(editToken, tripId, new byte[0], "image/jpeg"), HttpStatus.BAD_REQUEST, "VALIDATION");
    }

    @Test
    @DisplayName("한 장이 상한을 넘으면 413 PHOTO_TOO_LARGE")
    void rejectsTooLarge() {
        assertProblem(upload(editToken, tripId, jpeg(64 * KB + 1), "image/jpeg"), HttpStatus.CONTENT_TOO_LARGE,
                "PHOTO_TOO_LARGE");
        assertThat(upload(editToken, tripId, jpeg(64 * KB), "image/jpeg")).hasStatus(HttpStatus.CREATED);
    }

    @Test
    @DisplayName("여행의 용량을 넘으면 409 PHOTO_QUOTA_EXCEEDED이고 저장소에도 남기지 않는다")
    void rejectsOverQuota() {
        assertThat(upload(editToken, tripId, jpeg(60 * KB), "image/jpeg")).hasStatus(HttpStatus.CREATED);
        assertThat(upload(editToken, tripId, jpeg(60 * KB), "image/jpeg")).hasStatus(HttpStatus.CREATED);

        assertProblem(upload(editToken, tripId, jpeg(31 * KB), "image/jpeg"), HttpStatus.CONFLICT,
                "PHOTO_QUOTA_EXCEEDED");
        assertThat(upload(editToken, tripId, jpeg(30 * KB), "image/jpeg")).hasStatus(HttpStatus.CREATED);
        assertThat(totalSize()).isEqualTo(150 * KB);
    }

    @Test
    @DisplayName("같은 여행에 동시에 올려도 용량을 넘지 않는다")
    void quotaHoldsUnderConcurrency() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(6);
        try {
            List<Future<MvcTestResult>> results = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                Callable<MvcTestResult> call = () -> upload(editToken, tripId, jpeg(40 * KB), "image/jpeg");
                results.add(pool.submit(call));
            }
            int created = 0;
            for (Future<MvcTestResult> result : results) {
                int status = result.get().getResponse().getStatus();
                assertThat(status).isIn(201, 409);
                created += status == 201 ? 1 : 0;
            }
            assertThat(created).isEqualTo(3);
            assertThat(totalSize()).isEqualTo(120 * KB);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("보기 권한으로 올리면 403")
    void viewerCannotUpload() {
        assertProblem(upload(viewToken, tripId, jpeg(KB), "image/jpeg"), HttpStatus.FORBIDDEN, "FORBIDDEN");
        assertThat(photoCount()).isZero();
    }

    @Test
    @DisplayName("다른 여행의 토큰으로는 올리지도 보지도 못한다")
    void otherTripToken() {
        String url = read(upload(editToken, tripId, jpeg(KB), "image/jpeg"), "$.url");
        String otherToken = trips.token(InviteRole.EDIT);

        assertProblem(upload(otherToken, tripId, jpeg(KB), "image/jpeg"), HttpStatus.FORBIDDEN, "FORBIDDEN");
        assertProblem(mvc.get().uri(url).header("Authorization", "Bearer " + otherToken).exchange(),
                HttpStatus.FORBIDDEN, "FORBIDDEN");
    }

    @Test
    @DisplayName("다른 여행 경로로 내 사진 id를 물으면 404다. 사진은 그 여행에만 있다")
    void photoBelongsToItsTrip() {
        UUID photoId = readUuid(upload(editToken, tripId, jpeg(KB), "image/jpeg"), "$.id");
        TestTrips.Member other = trips.newMember(InviteRole.VIEW);
        UUID otherTrip = other.tripId();
        String otherToken = other.token();

        assertProblem(mvc.get().uri("/api/trips/" + otherTrip + "/photos/" + photoId)
                .header("Authorization", "Bearer " + otherToken).exchange(), HttpStatus.NOT_FOUND, "NOT_FOUND");
        assertProblem(mvc.get().uri("/api/trips/" + tripId + "/photos/" + UUID.randomUUID())
                .header("Authorization", "Bearer " + viewToken).exchange(), HttpStatus.NOT_FOUND, "NOT_FOUND");
    }

    @Test
    @DisplayName("토큰이 없으면 401. 로그인 세션만으로는 부르지 못한다")
    void requiresToken() {
        String url = read(upload(editToken, tripId, jpeg(KB), "image/jpeg"), "$.url");

        assertProblem(mvc.post().uri("/api/trips/" + tripId + "/photos").contentType("image/jpeg")
                .content(jpeg(KB)).exchange(), HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
        assertProblem(mvc.get().uri(url).with(kakaoLogin(newKakaoId(), "남")).exchange(), HttpStatus.UNAUTHORIZED,
                "UNAUTHORIZED");
    }

    private MvcTestResult upload(String token, UUID trip, byte[] bytes, String contentType) {
        return mvc.post().uri("/api/trips/" + trip + "/photos")
                .header("Authorization", "Bearer " + token)
                .contentType(contentType)
                .content(bytes)
                .exchange();
    }

    private long photoCount() {
        return jdbc.sql("select count(*) from photo where trip_id = ?").param(tripId).query(Long.class).single();
    }

    private long totalSize() {
        return jdbc.sql("select coalesce(sum(size_bytes), 0) from photo where trip_id = ?").param(tripId)
                .query(Long.class).single();
    }

    private static void assertProblem(MvcTestResult result, HttpStatus status, String code) {
        assertThat(result).hasStatus(status)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo(code);
    }

    private static byte[] jpeg(int size) {
        return withHeader(size, new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0});
    }

    private static byte[] png(int size) {
        return withHeader(size, new byte[] {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'});
    }

    private static byte[] webp(int size) {
        return withHeader(size, new byte[] {'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P'});
    }

    /** 앞머리 뒤를 무작위 값으로 채운다. 같은 내용이 저장소에서 섞이지 않게 한다. */
    private static byte[] withHeader(int size, byte[] header) {
        byte[] bytes = new byte[size];
        new java.util.Random().nextBytes(bytes);
        System.arraycopy(header, 0, bytes, 0, Math.min(header.length, size));
        return bytes;
    }

    record Row(UUID tripId, UUID uploadedBy, String objectKey, String contentType, long sizeBytes) {
    }
}
