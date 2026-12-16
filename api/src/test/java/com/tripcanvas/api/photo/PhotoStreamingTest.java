package com.tripcanvas.api.photo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.trip.TripRepository;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.transaction.support.TransactionTemplate;

/** 사진을 통째로 메모리에 올리지 않고 흘려 보낸다(결정 0053). 머리글과 끊김은 실제 서버 포트로 본다. */
@ApiIntegrationTest
class PhotoStreamingTest {

    @LocalServerPort
    int port;

    @Autowired
    TestTrips trips;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    PhotoStorage storage;

    @Autowired
    PhotoRepository photos;

    @Autowired
    TripRepository tripRepository;

    @Autowired
    TransactionTemplate transaction;

    @Autowired
    PhotoProperties properties;

    @Autowired
    JwtDecoder jwtDecoder;

    private final HttpClient http = HttpClient.newHttpClient();
    private TestTrips.Member member;

    @BeforeEach
    void setUp() {
        member = trips.newMember(InviteRole.EDIT);
    }

    @Test
    @DisplayName("Content-Length 없이 올려도 받고, 볼 때는 Content-Length와 캐시 머리글이 있다")
    void chunkedUploadAndHeaders() throws Exception {
        byte[] jpeg = jpeg(60_000);

        HttpResponse<String> uploaded = http.send(post(BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(jpeg))),
                BodyHandlers.ofString());
        assertThat(uploaded.statusCode()).isEqualTo(201);
        HttpResponse<byte[]> viewed = http.send(HttpRequest.newBuilder(
                        uri(uploaded.headers().firstValue("Location").orElseThrow()))
                .header("Authorization", "Bearer " + member.token()).build(), BodyHandlers.ofByteArray());

        assertThat(viewed.statusCode()).isEqualTo(200);
        assertThat(viewed.body()).isEqualTo(jpeg);
        assertThat(viewed.headers().firstValue("Content-Length")).hasValue("60000");
        assertThat(viewed.headers().firstValue("Transfer-Encoding")).isEmpty();
        assertThat(viewed.headers().firstValue("Content-Type")).hasValue("image/jpeg");
        assertThat(viewed.headers().allValues("Cache-Control"))
                .containsExactly("max-age=31536000, private, immutable");
        assertThat(viewed.headers().firstValue("Content-Disposition").orElseThrow()).startsWith("inline");
        assertThat(viewed.headers().firstValue("Content-Security-Policy")).hasValue("default-src 'none'; sandbox");
    }

    @Test
    @DisplayName("Content-Length 없이 상한을 넘겨 올리면 413이고 아무것도 남기지 않는다")
    void chunkedTooLarge() throws Exception {
        HttpResponse<String> response = http.send(
                post(BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(jpeg(64 * 1024 + 1)))),
                BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(413);
        assertThat(response.body()).contains("PHOTO_TOO_LARGE");
        assertThat(rows()).isZero();
        assertThat(tempFiles()).isEmpty();
    }

    @Test
    @DisplayName("올리기가 되든 안 되든 임시 파일을 남기지 않는다. 저장소가 실패하면 502이고 행도 없다")
    void removesTempFile() throws Exception {
        service(storage).upload(member.tripId(), member.participantId(), new ByteArrayInputStream(jpeg(1000)));
        assertThat(tempFiles()).isEmpty();

        PhotoService failing = service(new WrappedStorage(storage) {
            @Override
            public void put(String key, Path file, String contentType) {
                assertThat(file).hasSize(1000);
                throw new StorageException("꺼졌다", null);
            }
        });
        assertThatThrownBy(() -> failing.upload(member.tripId(), member.participantId(),
                new ByteArrayInputStream(jpeg(1000)))).isInstanceOfSatisfying(ApiException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.STORAGE_UNAVAILABLE));
        assertThat(rows()).isEqualTo(1);
        assertThat(tempFiles()).isEmpty();
    }

    @Test
    @DisplayName("첫 바이트를 읽기 전에 저장소가 끊기면 502이고, 1년 캐시 머리글이 오류에 남지 않는다")
    void storageFailsBeforeFirstByte() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();

        assertThatThrownBy(() -> viewFailingAfter(0, response)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.code()).isEqualTo(ErrorCode.STORAGE_UNAVAILABLE));
        assertThat(response.getHeaderNames()).isEmpty();
    }

    @Test
    @DisplayName("보내는 중에 저장소가 끊기면 오류 본문을 덧붙이지 않고 연결을 끊는다")
    void storageFailsHalfway() {
        MockHttpServletResponse response = new MockHttpServletResponse();

        assertThatThrownBy(() -> viewFailingAfter(30_000, response)).isInstanceOf(IOException.class);
        assertThat(response.isCommitted()).isTrue();
        assertThat(response.getContentAsByteArray()).hasSize(30_000);
    }

    @Test
    @DisplayName("받던 쪽이 그만두면 저장소 연결을 놓는다. 연결 수(50개)보다 많이 그만둬도 다음 사진을 연다")
    void releasesConnectionWhenAbandoned() throws Exception {
        String key = PhotoStorage.tripPrefix(member.tripId()) + UUID.randomUUID() + ".jpg";
        byte[] jpeg = jpeg(60_000);
        PhotoFiles.put(storage, key, jpeg);

        for (int i : IntStream.range(0, 60).toArray()) {
            try (PhotoStorage.StoredFile file = storage.open(key)) {
                assertThat(file.size()).isEqualTo(60_000);
                assertThat(file.content().read()).isEqualTo(0xFF);
            }
        }

        assertThat(PhotoFiles.read(storage, key)).isEqualTo(jpeg);
    }

    /** 저장소가 {@code bytes}만큼 주고 끊기는 사진을 본다. */
    private void viewFailingAfter(int bytes, MockHttpServletResponse response) throws IOException {
        UUID photoId = service(storage).upload(member.tripId(), member.participantId(),
                new ByteArrayInputStream(jpeg(60_000))).id();
        PhotoService failing = service(new WrappedStorage(storage) {
            @Override
            public StoredFile open(String key) {
                InputStream content = new InputStream() {
                    private int left = bytes;

                    @Override
                    public int read() {
                        if (left-- == 0) {
                            throw new StorageException("끊겼다", null);
                        }
                        return 1;
                    }

                    @Override
                    public int read(byte[] buffer, int offset, int length) {
                        if (left == 0) {
                            throw new StorageException("끊겼다", null);
                        }
                        int count = Math.min(left, length);
                        left -= count;
                        return count;
                    }
                };
                return new StoredFile(content, 60_000);
            }
        });
        new PhotoController(failing).view(jwtDecoder.decode(member.token()), member.tripId(), photoId, response);
    }

    private PhotoService service(PhotoStorage with) {
        return new PhotoService(with, photos, tripRepository, jdbc, transaction, properties);
    }

    private HttpRequest post(HttpRequest.BodyPublisher body) {
        return HttpRequest.newBuilder(uri("/api/trips/" + member.tripId() + "/photos"))
                .header("Authorization", "Bearer " + member.token())
                .header("Content-Type", "image/jpeg")
                .POST(body).build();
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }

    private long rows() {
        return jdbc.sql("select count(*) from photo where trip_id = ?").param(member.tripId()).query(Long.class)
                .single();
    }

    private static List<Path> tempFiles() throws IOException {
        try (Stream<Path> files = Files.list(Path.of(System.getProperty("java.io.tmpdir")))) {
            return files.filter(file -> file.getFileName().toString().startsWith(PhotoService.TEMP_PREFIX)).toList();
        }
    }

    private static byte[] jpeg(int size) {
        byte[] bytes = new byte[size];
        new Random().nextBytes(bytes);
        bytes[0] = (byte) 0xFF;
        bytes[1] = (byte) 0xD8;
        bytes[2] = (byte) 0xFF;
        return bytes;
    }
}
