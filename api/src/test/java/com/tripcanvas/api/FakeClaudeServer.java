package com.tripcanvas.api;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Anthropic Messages API({@code api.anthropic.com})를 흉내 내는 HTTP 서버(결정 0081). 테스트는 실제 Anthropic을 부르지 않는다.
 *
 * <p>받은 요청(헤더와 본문)을 적어 두고, {@link #reply}로 정한 답을 준다. 정하지 않으면 빈 장소 목록을 준다.
 * 모든 테스트 클래스가 하나를 나눠 쓴다. 쓰는 테스트는 앞뒤로 {@link #reset()}을 부른다.
 */
public final class FakeClaudeServer implements AutoCloseable {

    /** 받은 요청. {@code authorization}은 머리글 값이고 {@code body}는 JSON 문자열이다. */
    public record Request(String method, String path, String authorization, String body) {
    }

    private record Reply(int status, String body) {
    }

    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final HttpServer server;
    private final ExecutorService executor;
    private final List<Request> requests = new CopyOnWriteArrayList<>();
    private volatile Reply reply = ok(message("end_turn", "{\"places\":[]}"));

    private FakeClaudeServer(HttpServer server, ExecutorService executor) {
        this.server = server;
        this.executor = executor;
    }

    public static FakeClaudeServer start() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            ExecutorService executor = Executors.newCachedThreadPool(runnable -> {
                Thread thread = new Thread(runnable, "fake-claude");
                thread.setDaemon(true);
                return thread;
            });
            FakeClaudeServer fake = new FakeClaudeServer(server, executor);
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

    /** 장소 이름을 구조화된 출력으로 돌려준다. */
    public void replyPlaces(String... names) {
        ObjectNode output = JSON.createObjectNode();
        ArrayNode places = output.putArray("places");
        for (String name : names) {
            places.add(name);
        }
        replyText("end_turn", output.toString());
    }

    /** 글 블록 하나짜리 답을 준다. 멈춘 까닭({@code stop_reason})도 정한다. */
    public void replyText(String stopReason, String text) {
        reply = ok(message(stopReason, text));
    }

    /** 상태 코드와 본문을 그대로 준다. */
    public void replyStatus(int status, String body) {
        reply = new Reply(status, body);
    }

    public List<Request> requests() {
        return List.copyOf(requests);
    }

    public void reset() {
        requests.clear();
        reply = ok(message("end_turn", "{\"places\":[]}"));
    }

    @Override
    public void close() {
        server.stop(0);
        executor.shutdownNow();
    }

    private void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            requests.add(new Request(exchange.getRequestMethod(), exchange.getRequestURI().getPath(),
                    exchange.getRequestHeaders().getFirst("Authorization"), body));
            Reply current = reply;
            byte[] bytes = current.body().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(current.status(), bytes.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(bytes);
            }
        }
    }

    private static Reply ok(String body) {
        return new Reply(200, body);
    }

    private static String message(String stopReason, String text) {
        ObjectNode message = JSON.createObjectNode();
        message.put("id", "msg_fake");
        message.put("type", "message");
        message.put("role", "assistant");
        message.put("model", "claude-haiku-5-5");
        ObjectNode block = message.putArray("content").addObject();
        block.put("type", "text");
        block.put("text", text);
        message.put("stop_reason", stopReason);
        message.putNull("stop_sequence");
        ObjectNode usage = message.putObject("usage");
        usage.put("input_tokens", 120);
        usage.put("output_tokens", 30);
        return message.toString();
    }
}
