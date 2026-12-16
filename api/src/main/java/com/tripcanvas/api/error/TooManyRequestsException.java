package com.tripcanvas.api.error;

/** 호출 제한에 걸렸다(결정 0045). 응답에 {@code Retry-After}가 붙는다. */
public class TooManyRequestsException extends ApiException {

    private final long retryAfterSeconds;

    /** @param retryAfterSeconds 다시 부를 수 있을 때까지의 초. 1 이상이다 */
    public TooManyRequestsException(long retryAfterSeconds) {
        super(ErrorCode.TOO_MANY_REQUESTS, "요청이 너무 많다. " + retryAfterSeconds + "초 뒤에 다시 보낸다.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    long retryAfterSeconds() {
        return retryAfterSeconds;
    }
}
