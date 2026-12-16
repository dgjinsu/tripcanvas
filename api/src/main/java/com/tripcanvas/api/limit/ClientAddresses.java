package com.tripcanvas.api.limit;

import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.HexFormat;

/**
 * 접속한 주소를 세는 단위로 바꾼다. IPv4는 주소 하나, IPv6는 앞 64비트다.
 * IPv6는 한 집이 앞 64비트를 통째로 받아, 주소 하나씩 세면 뒷자리만 바꿔 제한을 피할 수 있다.
 */
final class ClientAddresses {

    private ClientAddresses() {
    }

    static String unit(String remoteAddress) {
        String address = remoteAddress;
        // X-Forwarded-For의 IPv6는 Spring이 대괄호로 감싼다.
        if (address.startsWith("[") && address.endsWith("]")) {
            address = address.substring(1, address.length() - 1);
        }
        if (address.indexOf(':') < 0) {
            return address;
        }
        try {
            // 쌍점이 든 글은 JDK가 주소로만 읽는다. DNS를 묻지 않는다.
            InetAddress parsed = InetAddress.getByName(address);
            if (parsed instanceof Inet6Address ipv6) {
                return HexFormat.of().formatHex(Arrays.copyOf(ipv6.getAddress(), 8)) + "/64";
            }
            // ::ffff:203.0.113.7처럼 IPv4를 품은 주소는 IPv4로 센다.
            return parsed.getHostAddress();
        } catch (UnknownHostException e) {
            return address;
        }
    }
}
