package com.tripcanvas.api.account;

import com.tripcanvas.api.auth.KakaoAccount;
import com.tripcanvas.api.trip.TripService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 탈퇴(결정 0089). 사람 테이블이 없어서, 지울 것은 내가 만든 여행과 그 안의 것, 약관 동의(결정 0093)다.
 *
 * <p>초대받아 들어간 여행의 참여자 행에는 카카오 회원번호가 없다. 서버는 그것이 나인지 몰라서 남는다.
 */
@Service
class AccountService {

    private final TripService trips;
    private final TermsConsents consents;
    private final KakaoUnlink unlink;

    AccountService(TripService trips, TermsConsents consents, KakaoUnlink unlink) {
        this.trips = trips;
        this.consents = consents;
        this.unlink = unlink;
    }

    /**
     * 내가 만든 여행과 약관 동의를 모두 지우고 카카오 연결 끊기를 적는다. 한 트랜잭션이다. 카카오는 부르지 않는다.
     *
     * @return 연결 끊기를 적었으면 {@code true}. 커밋한 뒤 {@link KakaoUnlink#tryNow}를 부른다
     */
    @Transactional
    boolean withdraw(KakaoAccount me) {
        trips.deleteAllOwned(me);
        consents.delete(me.id());
        return unlink.schedule(me.id());
    }
}
