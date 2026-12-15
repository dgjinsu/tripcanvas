package com.tripcanvas.api.preview;

import java.net.InetAddress;
import java.net.UnknownHostException;
import org.apache.hc.client5.http.DnsResolver;

/**
 * HttpClient가 연결할 때 쓰는 DNS 해석기. 풀린 주소 가운데 하나라도 내부망이면 연결하지 않는다.
 *
 * <p>확인한 주소로 바로 연결하므로, 확인한 뒤 DNS 답이 바뀌는 수법(DNS rebinding)에 걸리지 않는다.
 * 리다이렉트로 옮긴 주소도 새로 연결할 때 다시 여기를 지난다.
 */
final class GuardedDnsResolver implements DnsResolver {

    private final HostResolver resolver;
    private final AddressGuard guard;

    GuardedDnsResolver(HostResolver resolver, AddressGuard guard) {
        this.resolver = resolver;
        this.guard = guard;
    }

    @Override
    public InetAddress[] resolve(String host) throws UnknownHostException {
        InetAddress[] addresses = resolver.resolve(host);
        if (addresses == null || addresses.length == 0) {
            throw new UnknownHostException(host);
        }
        for (InetAddress address : addresses) {
            if (guard.blocks(address)) {
                throw new BlockedAddressException(host);
            }
        }
        return addresses;
    }

    @Override
    public String resolveCanonicalHostname(String host) {
        return host;
    }
}
