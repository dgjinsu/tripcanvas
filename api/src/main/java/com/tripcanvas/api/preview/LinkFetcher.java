package com.tripcanvas.api.preview;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.Charset;
import java.time.Duration;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.client5.http.protocol.HttpClientContext;
import org.apache.hc.core5.http.ClassicHttpResponse;
import org.apache.hc.core5.http.ContentType;
import org.apache.hc.core5.http.Header;
import org.apache.hc.core5.http.HttpEntity;
import org.apache.hc.core5.http.HttpHeaders;
import org.apache.hc.core5.util.Timeout;
import org.jsoup.Jsoup;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 남의 페이지를 받아 Open Graph를 읽는다(docs/architecture.md '링크 미리보기').
 *
 * <ul>
 *   <li>연결할 주소는 {@link GuardedDnsResolver}가 확인한다. 내부망으로 풀리면 연결하지 않고 {@link Outcome.Blocked}다.
 *   <li>리다이렉트는 직접 따라간다. 5번까지, http·https만이다. 옮긴 주소도 연결할 때 다시 확인한다.
 *       카카오맵으로 옮기면 읽지 않고 멈춘다(결정 0007).
 *   <li>HTML만 읽는다. 본문은 앞 1MiB까지만 받고, 나머지는 받지 않고 연결을 끊는다.
 *   <li>프록시, 쿠키, 인증, 자동 재시도를 쓰지 않는다.
 * </ul>
 *
 * <p>전체 시간 제한은 부르는 쪽이 {@link Cancellation#cancel()}로 건다. 연결과 읽기에도 각각 같은 시간 제한이 있다.
 */
final class LinkFetcher implements AutoCloseable {

    static final int MAX_REDIRECTS = 5;
    static final int MAX_BODY_BYTES = 1024 * 1024;
    static final String USER_AGENT = "Mozilla/5.0 (compatible; TripCanvasLinkPreview/1.0)";

    private static final Logger log = LoggerFactory.getLogger(LinkFetcher.class);

    private final CloseableHttpClient client;

    LinkFetcher(HostResolver resolver, AddressGuard guard, Duration timeout) {
        Timeout limit = Timeout.of(timeout);
        this.client = HttpClients.custom()
                .setConnectionManager(PoolingHttpClientConnectionManagerBuilder.create()
                        .setDnsResolver(new GuardedDnsResolver(resolver, guard))
                        .setDefaultConnectionConfig(ConnectionConfig.custom()
                                .setConnectTimeout(limit)
                                .setSocketTimeout(limit)
                                .build())
                        .setMaxConnTotal(64)
                        .setMaxConnPerRoute(4)
                        .build())
                .setDefaultRequestConfig(RequestConfig.custom()
                        .setRedirectsEnabled(false)
                        .setResponseTimeout(limit)
                        .setConnectionRequestTimeout(limit)
                        .build())
                .disableRedirectHandling()
                .disableAutomaticRetries()
                .disableCookieManagement()
                .disableAuthCaching()
                .setUserAgent(USER_AGENT)
                .build();
    }

    /** 읽은 결과. */
    sealed interface Outcome {

        /** 받아서 읽었다. 페이지에 Open Graph가 없으면 필드가 비어 있다. */
        record Read(OpenGraph.Page page) implements Outcome {
        }

        /** 시간 초과, 연결 실패, 2xx가 아닌 응답, HTML이 아닌 응답, 리다이렉트가 너무 많음. */
        record Failed(String reason) implements Outcome {
        }

        /** 주소가 내부망으로 풀렸다. 연결하지 않았다. */
        record Blocked() implements Outcome {
        }

        /** 리다이렉트가 카카오맵으로 갔다. 읽지 않았다. */
        record KakaoMap(URI target) implements Outcome {
        }
    }

    /** 다른 스레드에서 지금 하는 요청을 끊는다. */
    static final class Cancellation {

        private final AtomicReference<HttpGet> current = new AtomicReference<>();
        private volatile boolean cancelled;

        void cancel() {
            cancelled = true;
            HttpGet request = current.get();
            if (request != null) {
                request.cancel();
            }
        }

        private boolean start(HttpGet request) {
            current.set(request);
            if (cancelled) {
                request.cancel();
            }
            return !cancelled;
        }
    }

    /** {@code uri}는 http·https이고 조각(#)이 없다. */
    Outcome fetch(URI uri, Cancellation cancellation) {
        URI current = uri;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            HttpGet request = new HttpGet(current);
            request.setHeader(HttpHeaders.ACCEPT, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1");
            request.setHeader(HttpHeaders.ACCEPT_LANGUAGE, "ko-KR,ko;q=0.9,en;q=0.5");
            if (!cancellation.start(request)) {
                return new Outcome.Failed("timeout");
            }
            ClassicHttpResponse response = null;
            try {
                response = client.executeOpen(null, request, HttpClientContext.create());
                int status = response.getCode();
                if (isRedirect(status)) {
                    URI next = redirectTarget(current, response.getFirstHeader(HttpHeaders.LOCATION));
                    if (next == null) {
                        return new Outcome.Failed("bad-redirect");
                    }
                    if (KakaoMapLinks.isKakaoMap(next)) {
                        return new Outcome.KakaoMap(next);
                    }
                    current = next;
                    continue;
                }
                if (status < 200 || status >= 300) {
                    return new Outcome.Failed("status-" + status);
                }
                return read(response.getEntity(), current);
            } catch (IOException e) {
                if (isBlocked(e)) {
                    return new Outcome.Blocked();
                }
                return new Outcome.Failed(cancellation.cancelled ? "timeout" : e.getClass().getSimpleName());
            } catch (RuntimeException e) {
                // 주소 모양이 HttpClient가 받지 못하는 꼴이다.
                log.debug("링크 미리보기 요청 실패: {}", e.getClass().getSimpleName());
                return new Outcome.Failed(e.getClass().getSimpleName());
            } finally {
                // 남은 본문을 받지 않고 연결을 끊는다. 닫기만 하면 HttpClient가 본문 끝까지 읽는다.
                request.cancel();
                closeQuietly(response);
            }
        }
        return new Outcome.Failed("too-many-redirects");
    }

    private static Outcome read(HttpEntity entity, URI pageUri) throws IOException {
        if (entity == null) {
            return new Outcome.Failed("no-body");
        }
        ContentType type = ContentType.parseLenient(entity.getContentType());
        String mime = type == null ? "" : type.getMimeType().toLowerCase(Locale.ROOT);
        if (!mime.equals("text/html") && !mime.equals("application/xhtml+xml")) {
            return new Outcome.Failed("not-html");
        }
        byte[] body;
        try (InputStream in = entity.getContent()) {
            body = in.readNBytes(MAX_BODY_BYTES);
        }
        Charset charset = type.getCharset();
        // 문자셋이 헤더에 없으면 jsoup이 <meta charset>과 BOM을 보고, 그래도 없으면 UTF-8로 읽는다.
        var document = Jsoup.parse(new ByteArrayInputStream(body), charset == null ? null : charset.name(),
                pageUri.toString());
        return new Outcome.Read(OpenGraph.read(document));
    }

    private static boolean isRedirect(int status) {
        return status == 301 || status == 302 || status == 303 || status == 307 || status == 308;
    }

    /** {@code Location}을 지금 주소 기준으로 풀고 조각을 뗀다. http·https가 아니거나 읽을 수 없으면 {@code null}이다. */
    static URI redirectTarget(URI current, Header location) {
        if (location == null || location.getValue() == null || location.getValue().isBlank()) {
            return null;
        }
        try {
            URI resolved = current.resolve(new URI(location.getValue().strip()));
            return LinkUrls.normalize(resolved);
        } catch (URISyntaxException | IllegalArgumentException e) {
            return null;
        }
    }

    private static boolean isBlocked(Throwable e) {
        for (Throwable cause = e; cause != null; cause = cause.getCause()) {
            if (cause instanceof BlockedAddressException) {
                return true;
            }
        }
        return false;
    }

    private static void closeQuietly(ClassicHttpResponse response) {
        if (response == null) {
            return;
        }
        try {
            response.close();
        } catch (IOException | RuntimeException e) {
            // 이미 끊은 연결이다.
        }
    }

    @Override
    public void close() throws IOException {
        client.close();
    }
}
