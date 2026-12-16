package com.tripcanvas.api;

import com.tripcanvas.api.preview.AddressGuard;
import com.tripcanvas.api.preview.HostResolver;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.regex.Pattern;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

/**
 * 링크 미리보기가 읽는 남의 사이트와 DNS를 흉내 낸다.
 *
 * <ul>
 *   <li><b>공용 사이트</b>: {@link #PUBLIC_SITE_ADDRESS}(127.0.0.2)에서 받는 {@link FakeSiteServer}.
 *       테스트에서는 이 주소 하나만 공용 인터넷으로 본다. 나머지 주소는 운영과 같은 규칙으로 막는다.
 *   <li><b>내부망 서버</b>: 127.0.0.1에서 받는 {@link FakeSiteServer}. 여기에 요청이 오면 차단이 뚫린 것이다.
 *   <li><b>가짜 DNS</b>: {@code *.site.test} 이름을 정한 주소로 푼다. IP 문자열과 {@code localhost}는 JDK가 그대로 읽는다.
 *       그 밖의 이름은 찾지 못한다. 실제 DNS를 묻지 않는다.
 * </ul>
 */
@TestConfiguration(proxyBeanMethods = false)
public class FakeSitesConfiguration {

    public static final String PUBLIC_SITE_ADDRESS = "127.0.0.2";
    public static final String INTERNAL_ADDRESS = "127.0.0.1";

    /** 공용 사이트. */
    public static final class PublicSite implements AutoCloseable {

        public final FakeSiteServer server;

        PublicSite(FakeSiteServer server) {
            this.server = server;
        }

        @Override
        public void close() {
            server.close();
        }
    }

    /** 내부망 서버. */
    public static final class InternalSite implements AutoCloseable {

        public final FakeSiteServer server;

        InternalSite(FakeSiteServer server) {
            this.server = server;
        }

        @Override
        public void close() {
            server.close();
        }
    }

    /** 이름마다 정한 주소로 푸는 DNS. 물어본 이름을 적어 둔다. */
    public static final class FakeDns implements HostResolver {

        private static final Pattern LITERAL = Pattern.compile("[0-9.]+|\\[?[0-9a-fA-F:.]*:[0-9a-fA-F:.]*]?");

        private final Map<String, InetAddress[]> names = new ConcurrentHashMap<>();
        private final Map<String, Deque<InetAddress[]>> onceAnswers = new ConcurrentHashMap<>();
        private final List<String> lookups = new CopyOnWriteArrayList<>();

        /** 다음 한 번만 이 주소로 답한다. 그다음부터는 {@link #put}으로 정한 주소다. 답이 바뀌는 DNS를 흉내 낸다. */
        public void answerOnce(String host, String... addresses) {
            onceAnswers.computeIfAbsent(host.toLowerCase(Locale.ROOT), key -> new ConcurrentLinkedDeque<>())
                    .add(parse(addresses));
        }

        public void put(String host, String... addresses) {
            names.put(host.toLowerCase(Locale.ROOT), parse(addresses));
        }

        private static InetAddress[] parse(String... addresses) {
            InetAddress[] resolved = new InetAddress[addresses.length];
            for (int i = 0; i < addresses.length; i++) {
                try {
                    resolved[i] = InetAddress.getByName(addresses[i]);
                } catch (UnknownHostException e) {
                    throw new IllegalArgumentException(addresses[i], e);
                }
            }
            return resolved;
        }

        public List<String> lookups() {
            return List.copyOf(lookups);
        }

        public void clearLookups() {
            lookups.clear();
        }

        @Override
        public InetAddress[] resolve(String host) throws UnknownHostException {
            String name = host.toLowerCase(Locale.ROOT);
            lookups.add(name);
            Deque<InetAddress[]> once = onceAnswers.get(name);
            InetAddress[] next = once == null ? null : once.poll();
            if (next != null) {
                return next;
            }
            InetAddress[] known = names.get(name);
            if (known != null) {
                return known.clone();
            }
            if (name.equals("localhost") || LITERAL.matcher(name).matches()) {
                return InetAddress.getAllByName(name);
            }
            throw new UnknownHostException(host);
        }
    }

    @Bean
    PublicSite publicSite() {
        return new PublicSite(FakeSiteServer.start(PUBLIC_SITE_ADDRESS));
    }

    @Bean
    InternalSite internalSite() {
        return new InternalSite(FakeSiteServer.start(INTERNAL_ADDRESS));
    }

    @Bean
    @Primary
    FakeDns fakeDns() {
        return new FakeDns();
    }

    /** 운영 규칙 그대로, 공용 사이트 주소 하나만 통과시킨다. */
    @Bean
    @Primary
    AddressGuard testAddressGuard() throws UnknownHostException {
        InetAddress publicSite = InetAddress.getByName(PUBLIC_SITE_ADDRESS);
        AddressGuard production = AddressGuard.internalAddresses();
        return address -> !address.equals(publicSite) && production.blocks(address);
    }
}
