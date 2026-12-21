package com.tripcanvas.api.error;

import java.util.stream.Collectors;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

/**
 * 모든 오류를 {@code application/problem+json}(RFC 9457)으로 돌려주고 {@code code}를 붙인다.
 *
 * <p>Spring Security 필터에서 난 401·403도 {@code ProblemSupport}가 여기로 넘긴다.
 */
@RestControllerAdvice
public class ApiExceptionHandler extends ResponseEntityExceptionHandler {

    @ExceptionHandler(ApiException.class)
    ResponseEntity<Object> handleApi(ApiException e) {
        return problem(e.code(), e.getMessage());
    }

    @ExceptionHandler(TooManyRequestsException.class)
    ResponseEntity<Object> handleTooManyRequests(TooManyRequestsException e) {
        ResponseEntity<Object> response = problem(e.code(), e.getMessage());
        return ResponseEntity.status(response.getStatusCode())
                .header(HttpHeaders.RETRY_AFTER, Long.toString(e.retryAfterSeconds()))
                .body(response.getBody());
    }

    @ExceptionHandler(AuthenticationException.class)
    ResponseEntity<Object> handleAuthentication(AuthenticationException e) {
        return problem(ErrorCode.UNAUTHORIZED, "로그인하거나 참여자 토큰을 보내야 한다.");
    }

    @ExceptionHandler(AccessDeniedException.class)
    ResponseEntity<Object> handleAccessDenied(AccessDeniedException e) {
        return problem(ErrorCode.FORBIDDEN, "이 요청을 할 권한이 없다.");
    }

    /** 경로의 id가 UUID가 아니면 그런 여행은 없다. 그 밖의 값이 틀리면 입력 오류다. */
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<Object> handleTypeMismatch(MethodArgumentTypeMismatchException e) {
        if (e.getParameter().hasParameterAnnotation(PathVariable.class)) {
            return problem(ErrorCode.NOT_FOUND, "찾는 것이 없다.");
        }
        return problem(ErrorCode.VALIDATION, "'" + e.getName() + "' 값이 맞지 않다.");
    }

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(
            MethodArgumentNotValidException ex, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        String detail = ex.getBindingResult().getFieldErrors().stream()
                .map(error -> error.getField() + ": " + error.getDefaultMessage())
                .sorted()
                .collect(Collectors.joining(", "));
        return problem(ErrorCode.VALIDATION, detail.isEmpty() ? "입력이 맞지 않다." : detail);
    }

    /** Spring MVC가 만든 오류(JSON을 못 읽음, 없는 경로 등)에도 {@code code}를 붙인다. */
    @Override
    protected ResponseEntity<Object> handleExceptionInternal(
            Exception ex, Object body, HttpHeaders headers, HttpStatusCode statusCode, WebRequest request) {
        ResponseEntity<Object> response = super.handleExceptionInternal(ex, body, headers, statusCode, request);
        if (response != null && response.getBody() instanceof ProblemDetail problem) {
            ErrorCode code = ErrorCode.forStatus(statusCode.value());
            boolean hasCode = problem.getProperties() != null && problem.getProperties().containsKey("code");
            if (code != null && !hasCode) {
                problem.setProperty("code", code.name());
            }
        }
        return response;
    }

    static ResponseEntity<Object> problem(ErrorCode code, String detail) {
        HttpStatus status = code.status();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setProperty("code", code.name());
        return ResponseEntity.status(status).body(problem);
    }
}
