package com.tripcanvas.api.error;

import org.springframework.http.HttpStatus;

/** 오류 응답의 {@code code}. docs/architecture.md 'API'의 오류 표와 같다. */
public enum ErrorCode {
    VALIDATION(HttpStatus.BAD_REQUEST),
    UNAUTHORIZED(HttpStatus.UNAUTHORIZED),
    FORBIDDEN(HttpStatus.FORBIDDEN),
    /** 카카오로 로그인했지만 지금 판의 이용약관과 개인정보 처리방침에 동의하지 않았다(결정 0093). */
    CONSENT_REQUIRED(HttpStatus.FORBIDDEN),
    NOT_FOUND(HttpStatus.NOT_FOUND),
    COLOR_TAKEN(HttpStatus.CONFLICT),
    NO_COLOR_LEFT(HttpStatus.CONFLICT),
    /** 화면이 보여 준 약관이나 처리방침의 판이 지금 판과 다르다. 화면을 새로 고쳐 다시 동의한다(결정 0093). */
    CONSENT_OUTDATED(HttpStatus.CONFLICT),
    INVITE_EXPIRED(HttpStatus.GONE),
    /** 카카오 로컬 API나 길찾기가 실패했거나, 3초 안에 답하지 않았거나, 한도를 넘었다. */
    KAKAO_UNAVAILABLE(HttpStatus.BAD_GATEWAY),
    /** 해외 장소 검색이나 해외 가까운 역(Photon)이 꺼져 있거나, 실패했거나, 3초 안에 답하지 않았다(결정 0087, 0106). */
    WORLD_SEARCH_UNAVAILABLE(HttpStatus.BAD_GATEWAY),
    /** 가계부의 환율(Frankfurter)이 꺼져 있거나, 실패했거나, 3초 안에 답하지 않았다(결정 0094). */
    EXCHANGE_RATE_UNAVAILABLE(HttpStatus.BAD_GATEWAY),
    /** 한국어 해외 장소 검색(Nominatim)을 부를 차례가 많이 밀렸다. 서버 전체에서 1초에 한 번까지만 부른다(결정 0096). */
    WORLD_SEARCH_BUSY(HttpStatus.SERVICE_UNAVAILABLE),
    /** 해외 장소의 영업시간·전화·웹사이트(Nominatim)가 꺼져 있거나, 실패했거나, 5초 안에 답하지 않았다(결정 0105). */
    PLACE_DETAILS_UNAVAILABLE(HttpStatus.BAD_GATEWAY),
    /** 해외 장소의 영업시간을 부를 차례가 많이 밀렸다. 한국어 검색과 함께 서버 전체에서 1초에 한 번까지다(결정 0105). */
    PLACE_DETAILS_BUSY(HttpStatus.SERVICE_UNAVAILABLE),
    /** 해외 숙소의 가까운 역(Photon)을 찾을 차례가 많이 밀렸다. 서버 전체에서 간격을 두고 부른다(결정 0106). */
    WORLD_STATION_BUSY(HttpStatus.SERVICE_UNAVAILABLE),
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
    /** 서버에 VAPID 키가 없어 웹 푸시가 꺼져 있다. 이 기기 알림을 켤 수 없다(결정 0092). */
    PUSH_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE);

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
