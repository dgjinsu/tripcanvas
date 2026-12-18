package com.tripcanvas.api.error;

import org.springframework.http.HttpStatus;

/** 오류 응답의 {@code code}. docs/architecture.md 'API'의 오류 표와 같다. */
public enum ErrorCode {
    VALIDATION(HttpStatus.BAD_REQUEST),
    UNAUTHORIZED(HttpStatus.UNAUTHORIZED),
    FORBIDDEN(HttpStatus.FORBIDDEN),
    NOT_FOUND(HttpStatus.NOT_FOUND),
    COLOR_TAKEN(HttpStatus.CONFLICT),
    NO_COLOR_LEFT(HttpStatus.CONFLICT),
    INVITE_EXPIRED(HttpStatus.GONE),
    /** 카카오 로컬 API나 길찾기가 실패했거나, 3초 안에 답하지 않았거나, 한도를 넘었다. */
    KAKAO_UNAVAILABLE(HttpStatus.BAD_GATEWAY),
    /** 사진 한 장이 상한(기본 5MB)을 넘었다. */
    PHOTO_TOO_LARGE(HttpStatus.CONTENT_TOO_LARGE),
    /** JPEG, PNG, WebP가 아니다. 파일 앞 바이트로 판단한다. */
    UNSUPPORTED_PHOTO(HttpStatus.UNSUPPORTED_MEDIA_TYPE),
    /** 여행의 사진 용량 상한(기본 500MB)을 넘는다. */
    PHOTO_QUOTA_EXCEEDED(HttpStatus.CONFLICT),
    /** 저장소 전체의 사진 상한(기본 10GB)을 넘는다. 여행의 용량이 남아 있어도 그렇다(결정 0053). */
    PHOTO_STORAGE_FULL(HttpStatus.CONFLICT),
    /** 한 사람이 가진 여행이 상한(기본 50개)에 닿았다. 하나를 지우면 다시 만들 수 있다(결정 0053). */
    TRIP_LIMIT_EXCEEDED(HttpStatus.CONFLICT),
    /** 파일 저장소가 실패했거나 설정되지 않았다. */
    STORAGE_UNAVAILABLE(HttpStatus.BAD_GATEWAY),
    /** 호출 제한에 걸렸다. {@code Retry-After}초 뒤에 다시 부를 수 있다(결정 0045). */
    TOO_MANY_REQUESTS(HttpStatus.TOO_MANY_REQUESTS),
    /** 카카오 길찾기를 오늘 부를 만큼 다 불렀다. 한국 시각으로 자정이 지나면 풀린다(결정 0050). */
    ROUTE_QUOTA_EXCEEDED(HttpStatus.TOO_MANY_REQUESTS),
    /** AI 장소 뽑기가 꺼져 있다. 서버에 Anthropic API 키가 없다(결정 0081). */
    AI_DISABLED(HttpStatus.SERVICE_UNAVAILABLE),
    /** AI 장소 뽑기를 오늘 서버 전체가 부를 만큼 다 불렀다. 한국 시각으로 자정이 지나면 풀린다(결정 0081). */
    AI_QUOTA_EXCEEDED(HttpStatus.TOO_MANY_REQUESTS),
    /** Anthropic API가 실패했거나, 제때 답하지 않았거나, 약속과 다른 답을 줬다(결정 0081). */
    AI_UNAVAILABLE(HttpStatus.BAD_GATEWAY);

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
