package com.tripcanvas.api.auth;

import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.participant.ParticipantRepository;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.Objects;
import java.util.UUID;
import java.util.function.BiPredicate;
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

    /**
     * 서명(HS256), {@code iss}, {@code exp}를 확인하고, {@code sub}·{@code trip}·{@code role}의 모양도 본다.
     * 모두 맞으면 마지막으로 DB에서 그 참여자가 아직 여행에 있는지 본다(결정 0036).
     * 내보낸 참여자이거나 지운 여행의 토큰이면 401이다.
     */
    @Bean
    JwtDecoder participantTokenDecoder(SecretKey participantTokenKey, ParticipantRepository participants) {
        return decoder(participantTokenKey, (participantId, tripId) ->
                participants.existsByIdAndTrip_IdAndRemovedAtIsNull(participantId, tripId));
    }

    /**
     * 여행에서 나가기(결정 0085)만 쓰는 확인기. 빈으로 두지 않는다. 다른 곳이 확인기를 타입으로 받기 때문이다.
     * 나간 사람의 참여자 행도 받는다. 이미 나간 토큰으로 다시 불러도 같은 답을 주려는 것이다.
     * 행이 없으면(지운 여행) 401이다.
     */
    static JwtDecoder leaveTokenDecoder(SecretKey participantTokenKey, ParticipantRepository participants) {
        return decoder(participantTokenKey, participants::existsByIdAndTrip_Id);
    }

    private static JwtDecoder decoder(SecretKey key, BiPredicate<UUID, UUID> member) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(key)
                .macAlgorithm(MacAlgorithm.HS256)
                .build();
        OAuth2TokenValidator<Jwt> token = new DelegatingOAuth2TokenValidator<>(
                JwtValidators.createDefaultWithIssuer(ParticipantTokens.ISSUER),
                new JwtClaimValidator<Instant>(JwtClaimNames.EXP, Objects::nonNull),
                ParticipantTokenConfig::validateClaims);
        // DelegatingOAuth2TokenValidator는 앞이 실패해도 모든 검사를 돌린다.
        // 서명 말고는 틀린 토큰으로 DB를 묻지 않게, 앞 검사가 모두 맞을 때만 DB를 본다.
        decoder.setJwtValidator(jwt -> {
            OAuth2TokenValidatorResult result = token.validate(jwt);
            return result.hasErrors() ? result : validateMembership(jwt, member);
        });
        return decoder;
    }

    private static OAuth2TokenValidatorResult validateMembership(Jwt jwt, BiPredicate<UUID, UUID> member) {
        UUID participantId = UUID.fromString(jwt.getSubject());
        UUID tripId = UUID.fromString(jwt.getClaimAsString(ParticipantTokens.TRIP_CLAIM));
        if (member.test(participantId, tripId)) {
            return OAuth2TokenValidatorResult.success();
        }
        return OAuth2TokenValidatorResult.failure(
                new OAuth2Error("invalid_token", "여행에 없는 참여자의 토큰이다.", null));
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
