package com.tripcanvas.api.preview;

import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;

/**
 * 링크 미리보기가 연결하면 안 되는 주소를 가린다(docs/architecture.md '링크 미리보기').
 *
 * <p>IPv4는 공용 인터넷이 아닌 범위(RFC 6890 등)를 막는다. IPv6는 전역 유니캐스트({@code 2000::/3})만 받고,
 * 그 안에서도 문서용·터널·IETF 예약 범위를 막는다. 루프백, 사설망, 링크 로컬(클라우드 메타데이터 {@code 169.254.169.254}),
 * 멀티캐스트, IPv4를 품은 IPv6 주소가 모두 여기서 걸린다.
 */
final class InternalAddresses {

    private InternalAddresses() {
    }

    /** 이 주소로 연결하면 안 되면 {@code true}다. */
    static boolean isInternal(InetAddress address) {
        if (address instanceof Inet4Address) {
            return isInternalV4(address.getAddress());
        }
        if (address instanceof Inet6Address) {
            return isInternalV6(address.getAddress());
        }
        return true;
    }

    private static boolean isInternalV4(byte[] b) {
        int a0 = b[0] & 0xFF;
        int a1 = b[1] & 0xFF;
        int a2 = b[2] & 0xFF;
        return a0 == 0                                   // 0.0.0.0/8 "이 네트워크"
                || a0 == 10                              // 10.0.0.0/8 사설망
                || a0 == 100 && (a1 & 0xC0) == 64        // 100.64.0.0/10 통신사 NAT
                || a0 == 127                             // 127.0.0.0/8 루프백
                || a0 == 169 && a1 == 254                // 169.254.0.0/16 링크 로컬, 클라우드 메타데이터
                || a0 == 172 && (a1 & 0xF0) == 16        // 172.16.0.0/12 사설망
                || a0 == 192 && a1 == 0 && a2 == 0       // 192.0.0.0/24 IETF 예약
                || a0 == 192 && a1 == 0 && a2 == 2       // 192.0.2.0/24 문서용
                || a0 == 192 && a1 == 88 && a2 == 99     // 192.88.99.0/24 6to4 중계
                || a0 == 192 && a1 == 168                // 192.168.0.0/16 사설망
                || a0 == 198 && (a1 & 0xFE) == 18        // 198.18.0.0/15 성능 시험
                || a0 == 198 && a1 == 51 && a2 == 100    // 198.51.100.0/24 문서용
                || a0 == 203 && a1 == 0 && a2 == 113     // 203.0.113.0/24 문서용
                || a0 >= 224;                            // 224.0.0.0/4 멀티캐스트, 240.0.0.0/4 예약, 브로드캐스트
    }

    private static boolean isInternalV6(byte[] b) {
        // ::ffff:a.b.c.d 꼴은 보통 Inet4Address로 바뀌어 오지만, 그대로 왔으면 안의 IPv4로 판단한다.
        if (isV4Mapped(b)) {
            return isInternalV4(new byte[] {b[12], b[13], b[14], b[15]});
        }
        int b0 = b[0] & 0xFF;
        int b1 = b[1] & 0xFF;
        int b2 = b[2] & 0xFF;
        if ((b0 & 0xE0) != 0x20) {
            // 2000::/3 밖. ::1, ::, fc00::/7, fe80::/10, ff00::/8, 64:ff9b::/96(NAT64) 등이 모두 여기다.
            return true;
        }
        return b0 == 0x20 && b1 == 0x01 && (b2 & 0xFE) == 0x00         // 2001::/23 IETF 예약(Teredo 포함)
                || b0 == 0x20 && b1 == 0x01 && b2 == 0x0D && (b[3] & 0xFF) == 0xB8  // 2001:db8::/32 문서용
                || b0 == 0x20 && b1 == 0x02                             // 2002::/16 6to4. 안에 IPv4를 품는다
                || b0 == 0x3F && b1 == 0xFF && (b2 & 0xF0) == 0x00;     // 3fff::/20 문서용
    }

    private static boolean isV4Mapped(byte[] b) {
        for (int i = 0; i < 10; i++) {
            if (b[i] != 0) {
                return false;
            }
        }
        return (b[10] & 0xFF) == 0xFF && (b[11] & 0xFF) == 0xFF;
    }
}
