package com.tripcanvas.api.limit;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 이 컨트롤러나 메서드의 호출 수를 센다(결정 0045). 메서드에 붙인 것이 클래스에 붙인 것을 이긴다.
 *
 * <p>경로가 아니라 실제로 부를 메서드를 보고 센다. 그래서 주소를 다르게 적어 제한을 피할 수 없다.
 */
@Target({ElementType.TYPE, ElementType.METHOD})
@Retention(RetentionPolicy.RUNTIME)
public @interface RateLimited {

    RateLimitGroup value();
}
