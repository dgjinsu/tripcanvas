package com.tripcanvas.api.limit;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class ClientAddressesTest {

    @Test
    @DisplayName("IPv4는 주소마다 센다")
    void ipv4() {
        assertThat(ClientAddresses.unit("203.0.113.7")).isEqualTo("203.0.113.7");
        assertThat(ClientAddresses.unit("203.0.113.8")).isNotEqualTo(ClientAddresses.unit("203.0.113.7"));
        assertThat(ClientAddresses.unit("::ffff:203.0.113.7")).isEqualTo("203.0.113.7");
    }

    @Test
    @DisplayName("IPv6는 앞 64비트로 센다. 뒷자리를 바꿔도 같은 곳이다")
    void ipv6() {
        String home = ClientAddresses.unit("2001:db8:1:2:aaaa:bbbb:cccc:dddd");

        assertThat(ClientAddresses.unit("2001:db8:1:2::1")).isEqualTo(home);
        assertThat(ClientAddresses.unit("[2001:db8:1:2::2]")).isEqualTo(home);
        assertThat(ClientAddresses.unit("2001:db8:1:3::1")).isNotEqualTo(home);
    }

    @Test
    @DisplayName("주소로 읽을 수 없는 글은 그대로 센다")
    void notAnAddress() {
        assertThat(ClientAddresses.unit("not:an:address")).isEqualTo("not:an:address");
        assertThat(ClientAddresses.unit("unknown")).isEqualTo("unknown");
    }
}
