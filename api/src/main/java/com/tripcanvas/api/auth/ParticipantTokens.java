package com.tripcanvas.api.auth;

import com.tripcanvas.api.invite.InviteRole;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Component;

/**
 * 참여자 토큰(JWT)을 발급한다. 실시간 서버도 같은 {@code JWT_SECRET}으로 확인한다(결정 0014).
 *
 * <p>내용은 {@code iss}, {@code sub}(참여자 id), {@code trip}(여행 id), {@code role}, {@code iat}, {@code exp}다.
 */
@Component
public class ParticipantTokens {

    public static final String ISSUER = "tripcanvas";
    public static final String TRIP_CLAIM = "trip";
    public static final String ROLE_CLAIM = "role";
    public static final Duration LIFETIME = Duration.ofDays(30);

    private final JwtEncoder encoder;

    ParticipantTokens(JwtEncoder participantTokenEncoder) {
        this.encoder = participantTokenEncoder;
    }

    public String issue(UUID participantId, UUID tripId, InviteRole role) {
        // JWT 시각은 초 단위다. 잘라 두어야 exp - iat가 정확히 30일이 된다.
        Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).type("JWT").build();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(ISSUER)
                .subject(participantId.toString())
                .claim(TRIP_CLAIM, tripId.toString())
                .claim(ROLE_CLAIM, role.name())
                .issuedAt(now)
                .expiresAt(now.plus(LIFETIME))
                .build();
        return encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }
}
