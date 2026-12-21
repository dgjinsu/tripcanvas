package com.tripcanvas.api.account;

import com.tripcanvas.api.account.AccountDtos.ConsentRequest;
import com.tripcanvas.api.account.AccountDtos.ConsentResponse;
import com.tripcanvas.api.account.AccountDtos.MeResponse;
import com.tripcanvas.api.account.TermsConsents.Consent;
import com.tripcanvas.api.auth.KakaoAccount;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.util.Optional;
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
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 로그인한 사람, 약관 동의(결정 0093), 탈퇴(결정 0089). 로그인한 사람의 세션으로 부른다.
 * 로그아웃은 {@code SecurityConfig}의 {@code POST /api/logout}이 맡는다.
 */
@RestController
class AccountController {

    private static final Logger log = LoggerFactory.getLogger(AccountController.class);

    /** 로그아웃({@code POST /api/logout})과 같은 일을 한다. 세션을 끝내고 {@code JSESSIONID}를 지운다. */
    private final LogoutHandler endSession = new CompositeLogoutHandler(
            new SecurityContextLogoutHandler(), new CookieClearingLogoutHandler("JSESSIONID"));

    private final AccountService accounts;
    private final TermsConsents consents;
    private final KakaoUnlink unlink;

    AccountController(AccountService accounts, TermsConsents consents, KakaoUnlink unlink) {
        this.accounts = accounts;
        this.consents = consents;
        this.unlink = unlink;
    }

    /** 로그인한 사람과 약관 동의. 동의하기 전에도 부른다. 화면은 이것으로 동의 화면을 띄울지 정한다. */
    @GetMapping("/api/me")
    @AllowedBeforeConsent
    MeResponse me(@AuthenticationPrincipal OAuth2User user) {
        KakaoAccount me = KakaoAccount.from(user);
        return response(me, consents.find(me.id()));
    }

    /**
     * 지금 판의 이용약관과 개인정보 처리방침에 동의한다. 화면이 보여 준 판이 지금 판과 다르면 적지 않고 409다.
     * 이미 동의했으면 시각만 바뀐다.
     */
    @PostMapping("/api/me/consent")
    @AllowedBeforeConsent
    MeResponse agree(@AuthenticationPrincipal OAuth2User user, @Valid @RequestBody ConsentRequest request) {
        KakaoAccount me = KakaoAccount.from(user);
        if (!LegalVersions.TERMS.equals(request.termsVersion())
                || !LegalVersions.PRIVACY.equals(request.privacyVersion())) {
            throw new ApiException(ErrorCode.CONSENT_OUTDATED, "약관이나 처리방침의 판이 바뀌었다. 화면을 새로 고쳐야 한다.");
        }
        return response(me, Optional.of(consents.agree(me.id())));
    }

    /**
     * 탈퇴한다. 내가 만든 여행과 약관 동의를 모두 지우고 카카오 연결 끊기를 적은 트랜잭션이 커밋된 뒤에 세션을 끝낸다.
     * 카카오 연결은 그다음 한 번 끊어 본다. 실패해도 탈퇴는 됐고, 적어 둔 일을 서버가 다시 한다.
     * 약관에 동의하지 않은 사람도 탈퇴할 수 있다.
     */
    @DeleteMapping("/api/me")
    @AllowedBeforeConsent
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

    private static MeResponse response(KakaoAccount me, Optional<Consent> consent) {
        return new MeResponse(me.nickname(), consent.map(ConsentResponse::from).orElse(null),
                consent.map(found -> !found.isCurrent()).orElse(true));
    }
}
