package com.tripcanvas.api.preview;

import java.net.InetAddress;

/** 링크 미리보기가 이 주소로 연결해도 되는지 정한다. 운영은 {@link InternalAddresses#isInternal}이다. */
@FunctionalInterface
public interface AddressGuard {

    boolean blocks(InetAddress address);

    static AddressGuard internalAddresses() {
        return InternalAddresses::isInternal;
    }
}
