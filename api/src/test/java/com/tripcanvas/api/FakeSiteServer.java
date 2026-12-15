package com.tripcanvas.api;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * 링크 미리보기가 읽는 남의 사이트를 흉내 내는 HTTP 서버. 정한 주소 하나에서만 받는다.
 *
 * <p>{@link FakeSitesConfiguration}이 공용 사이트(127.0.0.2)와 내부망 서버(127.0.0.1)로 하나씩 띄운다.
 * 경로마다 응답을 정하고, 받은 요청을 적어 둔다. 정하지 않은 경로는 404다.
 */
public final class FakeSiteServer implements AutoCloseable {

    /** 받은 요청. */
    public record Request(String method, String path, String host, String userAgent) {
    }

    private record Reply(int status, Map<String, String> headers, byte[] body, boolean hang) {
    }

    private final HttpServer server;
    private final ExecutorService executor;
    private final List<Request> requests = new CopyOnWriteArrayList<>();
    private final Map<String, Reply> replies = new ConcurrentHashMap<>();
    private volatile CountDownLatch release = new CountDownLatch(1);

    private FakeSiteServer(HttpServer server, ExecutorService executor) {
        this.server = server;
        this.executor = executor;
    }

    public static FakeSiteServer start(String bindAddress) {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getByName(bindAddress), 0), 0);
            ExecutorService executor = Executors.newCachedThreadPool(runnable -> {
                Thread thread = new Thread(runnable, "fake-site-" + bindAddress);
                thread.setDaemon(true);
                return thread;
            });
            FakeSiteServer fake = new FakeSiteServer(server, executor);
            server.createContext("/", fake::handle);
            server.setExecutor(executor);
            server.start();
            return fake;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    public int port() {
        return server.getAddress().getPort();
    }

    /** 그 경로에 HTML로 답한다. */
    public void html(String path, String html) {
        reply(path, 200, Map.of("Content-Type", "text/html; charset=UTF-8"), html.getBytes(StandardCharsets.UTF_8));
    }

    /** 그 경로에서 {@code location}으로 보낸다. */
    public void redirect(String path, int status, String location) {
        reply(path, status, Map.of("Location", location), new byte[0]);
    }

    public void reply(String path, int status, Map<String, String> headers, byte[] body) {
        replies.put(path, new Reply(status, headers, body, false));
    }

    /** 그 경로에 답하지 않고 {@link #reset()}까지 기다린다. */
    public void hang(String path) {
        replies.put(path, new Reply(200, Map.of("Content-Type", "text/html"), new byte[0], true));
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
            String path = exchange.getRequestURI().getRawPath();
            requests.add(new Request(exchange.getRequestMethod(), path,
                    exchange.getRequestHeaders().getFirst("Host"),
                    exchange.getRequestHeaders().getFirst("User-Agent")));
            Reply reply = replies.getOrDefault(path, new Reply(404, Map.of(), new byte[0], false));
            if (reply.hang()) {
                CountDownLatch waiting = release;
                waiting.await(30, TimeUnit.SECONDS);
            }
            reply.headers().forEach((name, value) -> exchange.getResponseHeaders().set(name, value));
            exchange.sendResponseHeaders(reply.status(), reply.body().length == 0 ? -1 : reply.body().length);
            if (reply.body().length > 0) {
                try (OutputStream out = exchange.getResponseBody()) {
                    out.write(reply.body());
                }
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (IOException e) {
            // 클라이언트가 먼저 끊었다.
        }
    }
}
