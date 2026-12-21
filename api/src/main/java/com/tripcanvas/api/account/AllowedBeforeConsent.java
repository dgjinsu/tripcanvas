package com.tripcanvas.api.account;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 약관에 동의하기 전에도 부를 수 있는 카카오 계정 API(결정 0093).
 *
 * <p>카카오 계정으로 하는 요청은 지금 판에 동의해야 받는다({@link ConsentRequiredInterceptor}).
 * 이 표시는 내가 누구인지 보기, 동의하기, 탈퇴, 탈퇴 전에 지워질 여행 보기에만 붙인다.
 * 동의하지 않은 사람도 나가거나 지울 수 있어야 해서다.
 */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@Documented
public @interface AllowedBeforeConsent {
}
