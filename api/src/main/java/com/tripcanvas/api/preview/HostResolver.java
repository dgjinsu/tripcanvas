package com.tripcanvas.api.preview;

import java.net.InetAddress;
import java.net.UnknownHostException;

/** 호스트 이름을 주소로 바꾼다. 운영은 시스템 DNS를 쓰고, 테스트는 가짜 DNS로 바꾼다. */
@FunctionalInterface
public interface HostResolver {

    InetAddress[] resolve(String host) throws UnknownHostException;

    /** 시스템 DNS. IP 문자열은 DNS를 묻지 않고 그대로 읽는다. */
    static HostResolver system() {
        return InetAddress::getAllByName;
    }
}
