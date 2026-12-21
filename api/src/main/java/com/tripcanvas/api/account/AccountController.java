package com.tripcanvas.api.account;

import com.tripcanvas.api.auth.KakaoAccount;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.authentication.logout.CompositeLogoutHandler;
import org.springframework.security.web.authentication.logout.CookieClearingLogoutHandler;
import org.springframework.security.web.authentication.logout.LogoutHandler;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.RestController;

/** 탈퇴(결정 0089). 로그인한 사람의 세션과 CSRF 헤더로 부른다. */
@RestController
class AccountController {

    private static final Logger log = LoggerFactory.getLogger(AccountController.class);

    /** 로그아웃({@code POST /api/logout})과 같은 일을 한다. 세션을 끝내고 {@code JSESSIONID}를 지운다. */
    private final LogoutHandler endSession = new CompositeLogoutHandler(
            new SecurityContextLogoutHandler(), new CookieClearingLogoutHandler("JSESSIONID"));

    private final AccountService accounts;
    private final KakaoUnlink unlink;

    AccountController(AccountService accounts, KakaoUnlink unlink) {
        this.accounts = accounts;
        this.unlink = unlink;
    }

    /**
     * 탈퇴한다. 내가 만든 여행을 모두 지우고 카카오 연결 끊기를 적은 트랜잭션이 커밋된 뒤에 세션을 끝낸다.
     * 카카오 연결은 그다음 한 번 끊어 본다. 실패해도 탈퇴는 됐고, 적어 둔 일을 서버가 다시 한다.
     */
    @DeleteMapping("/api/me")
    ResponseEntity<Void> withdraw(@AuthenticationPrincipal OAuth2User user, Authentication authentication,
            HttpServletRequest request, HttpServletResponse response) {
        KakaoAccount me = KakaoAccount.from(user);
        boolean unlinkScheduled = accounts.withdraw(me);
        endSession.logout(request, response, authentication);
        if (unlinkScheduled) {
            try {
                unlink.tryNow(me.id());
            } catch (RuntimeException e) {
                // 적어 둔 줄이 남아 있어 나중에 다시 한다. 회원번호는 로그에 남기지 않는다.
                log.warn("탈퇴한 사람의 카카오 연결 끊기를 바로 하지 못했다 ({})", e.getClass().getSimpleName());
            }
        }
        return ResponseEntity.noContent().build();
    }
}
