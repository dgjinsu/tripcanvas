package com.tripcanvas.api.limit;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.error.ApiExceptionHandler;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.http.converter.autoconfigure.HttpMessageConvertersAutoConfiguration;
import org.springframework.boot.jackson.autoconfigure.JacksonAutoConfiguration;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.tomcat.autoconfigure.servlet.TomcatServletWebServerAutoConfiguration;
import org.springframework.boot.webmvc.autoconfigure.DispatcherServletAutoConfiguration;
import org.springframework.boot.webmvc.autoconfigure.WebMvcAutoConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 운영처럼 Nginx 뒤에 있을 때 누구의 주소로 세는지 본다(결정 0045).
 *
 * <p>Nginx가 하는 일은 {@link #throughNginx}가 흉내 낸다. {@code X-Forwarded-For}를 접속한 주소 하나로 덮어쓰고 나머지 머리글은
 * 그대로 넘긴다(infra/nginx/snippets/proxy.conf). 진짜 Nginx는 infra/smoke-test.sh가 본다.
 *
 * <p>운영 설정(framework)은 다른 통합 테스트와 컨텍스트를 나눠 쓸 수 없다. DB 없이 이 기능만 띄운다.
 */
@SpringBootTest(
        classes = ForwardedAddressTest.App.class,
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                // compose.prod.yml의 SERVER_FORWARD_HEADERS_STRATEGY
                "server.forward-headers-strategy=framework",
                "tripcanvas.rate-limit.invite.address.capacity=3",
                "tripcanvas.rate-limit.invite.address.refill-per-minute=1",
        })
class ForwardedAddressTest {

    @LocalServerPort
    int port;

    private final HttpClient client = HttpClient.newHttpClient();

    @Test
    @DisplayName("Nginx가 적은 주소마다 따로 센다")
    void countsPerForwardedAddress() throws Exception {
        for (int i = 0; i < 3; i++) {
            assertThat(throughNginx("203.0.113.1", null).statusCode()).isEqualTo(200);
        }
        HttpResponse<String> blocked = throughNginx("203.0.113.1", null);

        assertThat(blocked.statusCode()).isEqualTo(429);
        assertThat(blocked.headers().firstValue("Retry-After")).contains("60");
        assertThat(blocked.body()).contains("TOO_MANY_REQUESTS");
        assertThat(throughNginx("203.0.113.2", null).statusCode()).isEqualTo(200);
    }

    @Test
    @DisplayName("보내는 쪽이 Forwarded 머리글로 주소를 꾸며도 Nginx가 적은 주소로 센다")
    void ignoresForwardedHeader() throws Exception {
        for (int i = 0; i < 3; i++) {
            assertThat(throughNginx("203.0.113.3", "for=198.51.100." + i).statusCode()).isEqualTo(200);
        }

        assertThat(throughNginx("203.0.113.3", "for=198.51.100.99").statusCode()).isEqualTo(429);
    }

    @Test
    @DisplayName("IPv6는 뒷자리를 바꿔도 같은 곳으로 센다")
    void countsIpv6Network() throws Exception {
        for (int i = 0; i < 3; i++) {
            assertThat(throughNginx("2001:db8:1:2::" + i, null).statusCode()).isEqualTo(200);
        }

        assertThat(throughNginx("2001:db8:1:2:ffff::1", null).statusCode()).isEqualTo(429);
    }

    private HttpResponse<String> throughNginx(String remoteAddress, String forwarded)
            throws IOException, InterruptedException {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/limited"))
                .header("X-Forwarded-For", remoteAddress);
        if (forwarded != null) {
            request.header("Forwarded", forwarded);
        }
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    @Configuration(proxyBeanMethods = false)
    @ImportAutoConfiguration({TomcatServletWebServerAutoConfiguration.class, DispatcherServletAutoConfiguration.class,
            WebMvcAutoConfiguration.class, JacksonAutoConfiguration.class,
            HttpMessageConvertersAutoConfiguration.class})
    @Import({RateLimitConfig.class, RateLimitInterceptor.class, RateLimiter.class, ApiExceptionHandler.class,
            LimitedController.class})
    static class App {

        @Bean
        MeterRegistry meterRegistry() {
            return new SimpleMeterRegistry();
        }
    }

    @RestController
    static class LimitedController {

        @GetMapping("/limited")
        @RateLimited(RateLimitGroup.INVITE)
        String limited() {
            return "ok";
        }
    }
}
