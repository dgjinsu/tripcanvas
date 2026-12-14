package com.tripcanvas.api.auth;

import com.tripcanvas.api.invite.InviteRole;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.Objects;
import java.util.UUID;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimNames;
import org.springframework.security.oauth2.jwt.JwtClaimValidator;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;

/**
 * 참여자 토큰의 서명 키, 발급기, 확인기.
 *
 * <p>키는 {@code JWT_SECRET} 문자열의 UTF-8 바이트 그대로다. base64로 풀지 않는다. 실시간 서버도 같게 읽어야 한다.
 */
@Configuration(proxyBeanMethods = false)
class ParticipantTokenConfig {

    static final int MIN_SECRET_BYTES = 32;

    @Bean
    SecretKey participantTokenKey(@Value("${tripcanvas.jwt.secret:}") String secret) {
        byte[] bytes = secret.getBytes(StandardCharsets.UTF_8);
        if (bytes.length < MIN_SECRET_BYTES) {
            throw new IllegalStateException(
                    "JWT_SECRET은 " + MIN_SECRET_BYTES + "바이트 이상이어야 한다. 루트 .env를 확인한다.");
        }
        return new SecretKeySpec(bytes, "HmacSHA256");
    }

    @Bean
    JwtEncoder participantTokenEncoder(SecretKey participantTokenKey) {
        return NimbusJwtEncoder.withSecretKey(participantTokenKey).algorithm(MacAlgorithm.HS256).build();
    }

    /** 서명(HS256), {@code iss}, {@code exp}를 확인하고, {@code sub}·{@code trip}·{@code role}의 모양도 본다. */
    @Bean
    JwtDecoder participantTokenDecoder(SecretKey participantTokenKey) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(participantTokenKey)
                .macAlgorithm(MacAlgorithm.HS256)
                .build();
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                JwtValidators.createDefaultWithIssuer(ParticipantTokens.ISSUER),
                new JwtClaimValidator<Instant>(JwtClaimNames.EXP, Objects::nonNull),
                ParticipantTokenConfig::validateClaims));
        return decoder;
    }

    private static OAuth2TokenValidatorResult validateClaims(Jwt jwt) {
        boolean valid = isUuid(jwt.getSubject())
                && isUuid(jwt.getClaimAsString(ParticipantTokens.TRIP_CLAIM))
                && isRole(jwt.getClaimAsString(ParticipantTokens.ROLE_CLAIM));
        if (valid) {
            return OAuth2TokenValidatorResult.success();
        }
        return OAuth2TokenValidatorResult.failure(
                new OAuth2Error("invalid_token", "참여자 토큰의 내용이 맞지 않다.", null));
    }

    private static boolean isUuid(String value) {
        if (value == null) {
            return false;
        }
        try {
            UUID.fromString(value);
            return true;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static boolean isRole(String value) {
        return Arrays.stream(InviteRole.values()).anyMatch(role -> role.name().equals(value));
    }
}
