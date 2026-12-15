package com.tripcanvas.api.error;

import org.springframework.http.HttpStatus;

/** 오류 응답의 {@code code}. docs/architecture.md 'API'의 M2 ~ M4 오류 표와 같다. */
public enum ErrorCode {
    VALIDATION(HttpStatus.BAD_REQUEST),
    UNAUTHORIZED(HttpStatus.UNAUTHORIZED),
    FORBIDDEN(HttpStatus.FORBIDDEN),
    NOT_FOUND(HttpStatus.NOT_FOUND),
    COLOR_TAKEN(HttpStatus.CONFLICT),
    NO_COLOR_LEFT(HttpStatus.CONFLICT),
    INVITE_EXPIRED(HttpStatus.GONE),
    /** 카카오 로컬 API가 실패했거나, 3초 안에 답하지 않았거나, 한도를 넘었다. */
    KAKAO_UNAVAILABLE(HttpStatus.BAD_GATEWAY);

    private final HttpStatus status;

    ErrorCode(HttpStatus status) {
        this.status = status;
    }

    public HttpStatus status() {
        return status;
    }

    /** 상태 코드 하나에 코드 하나뿐인 경우만 고른다. 409처럼 여럿이면 직접 고른다. */
    static ErrorCode forStatus(int status) {
        return switch (status) {
            case 400 -> VALIDATION;
            case 401 -> UNAUTHORIZED;
            case 403 -> FORBIDDEN;
            case 404 -> NOT_FOUND;
            default -> null;
        };
    }
}
