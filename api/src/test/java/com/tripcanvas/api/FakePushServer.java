package com.tripcanvas.api;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 웹 푸시의 푸시 서비스(FCM, 모질라, 애플, 마이크로소프트)를 흉내 내는 HTTP 서버(결정 0092). 받은 요청을 그대로 적어 둔다.
 *
 * <p>모든 테스트 클래스가 하나를 나눠 쓴다. 테스트마다 {@link #newEndpoint()}로 새 경로를 받아 기기 하나처럼 쓴다.
 * 그래서 {@code reset()}이 없다. 정하지 않은 경로는 201(보냄)로 답한다.
 */
public final class FakePushServer implements AutoCloseable {

    /** 받은 요청. 머리글 이름은 소문자다. 본문은 암호화된 바이트 그대로다. */
    public record Request(String method, String path, Map<String, String> headers, byte[] body) {

        public String header(String name) {
            return headers.get(name.toLowerCase(Locale.ROOT));
        }
    }

    private final HttpServer server;
    private final ExecutorService executor;
    private final List<Request> requests = new CopyOnWriteArrayList<>();
    private final Map<String, Integer> statuses = new ConcurrentHashMap<>();

    private FakePushServer(HttpServer server, ExecutorService executor) {
        this.server = server;
        this.executor = executor;
    }

    public static FakePushServer start() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            ExecutorService executor = Executors.newCachedThreadPool(runnable -> {
                Thread thread = new Thread(runnable, "fake-push");
                thread.setDaemon(true);
                return thread;
            });
            FakePushServer fake = new FakePushServer(server, executor);
            server.createContext("/", fake::handle);
            server.setExecutor(executor);
            server.start();
            return fake;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    /** {@code http://127.0.0.1:{포트}}. VAPID 서명의 {@code aud}가 이 값이어야 한다. */
    public String origin() {
        return "http://" + server.getAddress().getAddress().getHostAddress() + ":" + server.getAddress().getPort();
    }

    /** 새 기기의 푸시 주소. 경로가 겹치지 않는다. */
    public String newEndpoint() {
        return origin() + "/push/" + UUID.randomUUID();
    }

    /** 이 푸시 주소에 이 상태 코드로 답한다. */
    public void reply(String endpoint, int status) {
        statuses.put(pathOf(endpoint), status);
    }

    /** 이 푸시 주소가 받은 요청. 받은 차례대로다. */
    public List<Request> requests(String endpoint) {
        String path = pathOf(endpoint);
        return requests.stream().filter(request -> request.path().equals(path)).toList();
    }

    /**
     * 이 푸시 주소가 요청을 {@code count}개 받을 때까지 기다린다. 서버는 푸시를 뒤에서 보낸다.
     *
     * @throws AssertionError 5초 안에 다 오지 않으면
     */
    public List<Request> await(String endpoint, int count) {
        long deadline = System.nanoTime() + 5_000_000_000L;
        while (true) {
            List<Request> found = requests(endpoint);
            if (found.size() >= count) {
                return found;
            }
            if (System.nanoTime() > deadline) {
                throw new AssertionError("5초 안에 푸시가 " + count + "개 오지 않았다. 받은 수: " + found.size());
            }
            try {
                Thread.sleep(20);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new AssertionError(e);
            }
        }
    }

    @Override
    public void close() {
        server.stop(0);
        executor.shutdownNow();
    }

    private static String pathOf(String endpoint) {
        return URI.create(endpoint).getPath();
    }

    private void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            Map<String, String> headers = new TreeMap<>();
            exchange.getRequestHeaders().forEach((name, values) ->
                    headers.put(name.toLowerCase(Locale.ROOT), String.join(",", values)));
            byte[] body = exchange.getRequestBody().readAllBytes();
            String path = exchange.getRequestURI().getPath();
            requests.add(new Request(exchange.getRequestMethod(), path, headers, body));
            exchange.sendResponseHeaders(statuses.getOrDefault(path, 201), -1);
        }
    }
}
