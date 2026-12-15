package com.tripcanvas.api.preview;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.InetAddress;
import java.net.UnknownHostException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** 링크 미리보기가 연결하면 안 되는 주소. IP 문자열만 쓰므로 DNS를 묻지 않는다. */
class InternalAddressesTest {

    @ParameterizedTest
    @DisplayName("내부망과 예약 주소는 막는다")
    @ValueSource(strings = {
            // IPv4 루프백, 이 네트워크
            "127.0.0.1", "127.255.255.254", "0.0.0.0", "0.1.2.3",
            // 사설망
            "10.0.0.1", "10.255.255.255", "172.16.0.1", "172.31.255.255", "192.168.0.1", "192.168.255.255",
            // 링크 로컬, 클라우드 메타데이터
            "169.254.0.1", "169.254.169.254",
            // 통신사 NAT, IETF 예약, 6to4 중계, 성능 시험, 문서용
            "100.64.0.1", "100.127.255.255", "192.0.0.8", "192.88.99.1", "198.18.0.1", "198.19.255.255",
            "192.0.2.1", "198.51.100.1", "203.0.113.1",
            // 멀티캐스트, 예약, 브로드캐스트
            "224.0.0.1", "239.255.255.250", "240.0.0.1", "255.255.255.255",
            // IPv6 루프백, 지정 안 됨, IPv4 호환
            "::1", "::", "::127.0.0.1", "::10.0.0.1",
            // IPv4 매핑 (Java가 IPv4로 바꾼다)
            "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:169.254.169.254", "::ffff:192.168.1.1",
            // 고유 로컬, 링크 로컬, 사이트 로컬, 멀티캐스트
            "fc00::1", "fd12:3456:789a::1", "fe80::1", "febf::1", "fec0::1", "ff02::1",
            // NAT64, 버림, Teredo, 문서용, 6to4
            "64:ff9b::7f00:1", "64:ff9b::808:808", "64:ff9b:1::1", "100::1", "2001::1", "2001:0:4136:e378::1",
            "2001:db8::1", "3fff::1", "2002:7f00:1::1", "2002:0808:0808::1",
    })
    void blocksInternal(String ip) throws UnknownHostException {
        assertThat(InternalAddresses.isInternal(InetAddress.getByName(ip))).as(ip).isTrue();
    }

    @ParameterizedTest
    @DisplayName("공용 주소는 막지 않는다. 막는 범위의 바로 옆 주소도 그렇다")
    @ValueSource(strings = {
            "8.8.8.8", "1.1.1.1", "223.130.200.104", "211.249.220.24",
            "9.255.255.255", "11.0.0.0", "100.63.255.255", "100.128.0.0", "126.255.255.255", "128.0.0.0",
            "169.253.255.255", "169.255.0.0", "172.15.255.255", "172.32.0.0", "192.167.255.255", "192.169.0.0",
            "198.17.255.255", "198.20.0.0", "223.255.255.255", "::ffff:8.8.8.8",
            "2606:4700:4700::1111", "2001:4860:4860::8888", "2404:6800:4004:80a::200e", "2001:200::1",
            "3ffe::1",
    })
    void allowsPublic(String ip) throws UnknownHostException {
        assertThat(InternalAddresses.isInternal(InetAddress.getByName(ip))).as(ip).isFalse();
    }
}
