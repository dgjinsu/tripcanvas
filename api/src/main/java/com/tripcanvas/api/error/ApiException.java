package com.tripcanvas.api.error;

/** 정해진 {@link ErrorCode}로 돌려줄 오류. {@link ApiExceptionHandler}가 ProblemDetail로 바꾼다. */
public class ApiException extends RuntimeException {

    private final ErrorCode code;

    public ApiException(ErrorCode code, String detail) {
        super(detail);
        this.code = code;
    }

    public ErrorCode code() {
        return code;
    }
}
