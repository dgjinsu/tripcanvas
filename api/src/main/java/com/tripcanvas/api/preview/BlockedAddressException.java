package com.tripcanvas.api.preview;

import java.net.UnknownHostException;

/**
 * 호스트가 내부망 주소로 풀렸다. 연결하지 않는다.
 *
 * <p>HttpClient의 DNS 해석기에서 던지므로 {@link UnknownHostException}을 잇는다.
 */
final class BlockedAddressException extends UnknownHostException {

    BlockedAddressException(String host) {
        super("내부망 주소라 연결하지 않는다: " + host);
    }
}
