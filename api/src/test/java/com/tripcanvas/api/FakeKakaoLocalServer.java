package com.tripcanvas.api;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * 카카오 로컬 API({@code dapi.kakao.com}), 연결 끊기({@code kapi.kakao.com/v1/user/unlink}), 해외 장소 검색과 가까운 역 Photon({@code /api}, {@code /reverse}),
 * 한국어 해외 검색 Nominatim({@code /search})과 해외 장소의 영업시간({@code /lookup}), 가계부 환율 Frankfurter({@code /v2/rate/{통화}/KRW})를 흉내 내는 HTTP 서버. 받은 요청을 적어 두고, 경로마다 정한 응답을 준다.
 *
 * <p>모든 테스트 클래스가 하나를 나눠 쓴다. 쓰는 테스트는 앞뒤로 {@link #reset()}을 부른다.
 * 정하지 않은 경로는 404다.
 */
public final class FakeKakaoLocalServer implements AutoCloseable {

    /**
     * 받은 요청. {@code query}와 {@code form}(form 본문)은 디코딩한 값이다. 같은 이름이 여럿이면 마지막 값이다.
     * {@code rawQuery}는 받은 그대로의 쿼리다. 같은 이름의 파라미터를 여럿 볼 때 쓴다.
     */
    public record Request(String method, String path, Map<String, String> query, String authorization,
            Map<String, String> form, String userAgent, String rawQuery) {
    }

    private record Reply(int status, String body, boolean hang) {
    }

    private final HttpServer server;
    private final ExecutorService executor;
    private final List<Request> requests = new CopyOnWriteArrayList<>();
    private final Map<String, Reply> replies = new ConcurrentHashMap<>();
    private volatile CountDownLatch release = new CountDownLatch(1);

    private FakeKakaoLocalServer(HttpServer server, ExecutorService executor) {
        this.server = server;
        this.executor = executor;
    }

    public static FakeKakaoLocalServer start() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            ExecutorService executor = Executors.newCachedThreadPool(runnable -> {
                Thread thread = new Thread(runnable, "fake-kakao-local");
                thread.setDaemon(true);
                return thread;
            });
            FakeKakaoLocalServer fake = new FakeKakaoLocalServer(server, executor);
            server.createContext("/", fake::handle);
            server.setExecutor(executor);
            server.start();
            return fake;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    public String baseUrl() {
        return "http://" + server.getAddress().getHostString() + ":" + server.getAddress().getPort();
    }

    /** 그 경로에 상태 코드와 JSON 본문으로 답한다. */
    public void reply(String path, int status, String body) {
        replies.put(path, new Reply(status, body, false));
    }

    /** 그 경로에 답하지 않고 {@link #reset()}까지 기다린다. 시간 초과를 흉내 낸다. */
    public void hang(String path) {
        replies.put(path, new Reply(200, "{}", true));
    }

    public List<Request> requests() {
        return List.copyOf(requests);
    }

    /** 정한 응답과 받은 요청을 지우고, 기다리던 요청을 놓아준다. */
    public void reset() {
        replies.clear();
        requests.clear();
        CountDownLatch previous = release;
        release = new CountDownLatch(1);
        previous.countDown();
    }

    @Override
    public void close() {
        release.countDown();
        server.stop(0);
        executor.shutdownNow();
    }

    private void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            String path = exchange.getRequestURI().getPath();
            String contentType = exchange.getRequestHeaders().getFirst("Content-Type");
            String rawForm = contentType != null && contentType.startsWith("application/x-www-form-urlencoded")
                    ? new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)
                    : null;
            requests.add(new Request(exchange.getRequestMethod(), path,
                    parseQuery(exchange.getRequestURI().getRawQuery()),
                    exchange.getRequestHeaders().getFirst("Authorization"),
                    parseQuery(rawForm),
                    exchange.getRequestHeaders().getFirst("User-Agent"),
                    exchange.getRequestURI().getRawQuery()));
            Reply reply = replies.getOrDefault(path, new Reply(404, "{}", false));
            if (reply.hang()) {
                CountDownLatch waiting = release;
                waiting.await(30, TimeUnit.SECONDS);
            }
            byte[] body = reply.body().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json;charset=UTF-8");
            exchange.sendResponseHeaders(reply.status(), body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (IOException e) {
            // 클라이언트가 시간 초과로 먼저 끊었다.
        }
    }

    private static Map<String, String> parseQuery(String rawQuery) {
        Map<String, String> query = new LinkedHashMap<>();
        if (rawQuery == null || rawQuery.isEmpty()) {
            return query;
        }
        for (String pair : rawQuery.split("&")) {
            int index = pair.indexOf('=');
            String name = index < 0 ? pair : pair.substring(0, index);
            String value = index < 0 ? "" : pair.substring(index + 1);
            query.put(URLDecoder.decode(name, StandardCharsets.UTF_8), URLDecoder.decode(value, StandardCharsets.UTF_8));
        }
        return query;
    }
}
