package com.tripcanvas.api.limit;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 호출 제한 설정({@code tripcanvas.rate-limit}, 결정 0045).
 *
 * @param places 장소 검색, 주소 찾기, 가까운 역
 * @param worldPlaces 해외 장소 검색과 주소 찾기(결정 0087)
 * @param worldKoreanSearch 한국어로 찾는 해외 장소 검색(결정 0096)
 * @param worldStation 해외 숙소의 가까운 역(결정 0106)
 * @param routes 이동 시간
 * @param preview 후보 미리보기
 * @param photoUpload 사진 올리기
 * @param invite 초대 확인과 입장
 * @param recap 여행 기록 보기
 * @param recapPhoto 여행 기록의 사진
 * @param exchangeRates 가계부의 환율(결정 0094)
 * @param push 댓글 알림 부탁(결정 0092)
 * @param worldPlaceDetails 해외 장소의 영업시간·전화·웹사이트(결정 0105)
 */
@ConfigurationProperties("tripcanvas.rate-limit")
record RateLimitProperties(Rules places, Rules worldPlaces, Rules worldKoreanSearch, Rules worldStation, Rules routes,
        Rules preview, Rules photoUpload, Rules invite, Rules recap, Rules recapPhoto, Rules exchangeRates, Rules push,
        Rules worldPlaceDetails) {

    RateLimitProperties {
        if (places == null || worldPlaces == null || worldKoreanSearch == null || worldStation == null || routes == null
                || preview == null
                || photoUpload == null || invite == null || recap == null || recapPhoto == null || exchangeRates == null
                || push == null || worldPlaceDetails == null) {
            throw new IllegalArgumentException("tripcanvas.rate-limit: places, world-places, world-korean-search,"
                    + " world-station, routes, preview, photo-upload, invite, recap, recap-photo, exchange-rates, push,"
                    + " world-place-details를 모두 정한다.");
        }
    }

    Rules of(RateLimitGroup group) {
        return switch (group) {
            case PLACES -> places;
            case WORLD_PLACES -> worldPlaces;
            case WORLD_KOREAN_SEARCH -> worldKoreanSearch;
            case WORLD_STATION -> worldStation;
            case ROUTES -> routes;
            case PREVIEW -> preview;
            case PHOTO_UPLOAD -> photoUpload;
            case INVITE -> invite;
            case RECAP -> recap;
            case RECAP_PHOTO -> recapPhoto;
            case EXCHANGE_RATES -> exchangeRates;
            case PUSH -> push;
            case WORLD_PLACE_DETAILS -> worldPlaceDetails;
        };
    }

    /**
     * 묶음 하나의 제한. 둘 다 있으면 둘 다 지켜야 한다.
     *
     * @param person 사람(참여자 토큰의 참여자)마다. 없으면 사람으로 세지 않는다
     * @param address 접속한 주소마다. 없으면 주소로 세지 않는다
     */
    record Rules(Limit person, Limit address) {
    }

    /**
     * 한 사람이나 한 주소가 부를 수 있는 양.
     *
     * @param capacity 쉬었다가 한꺼번에 부를 수 있는 횟수
     * @param refillPerMinute 1분마다 다시 채워지는 횟수. 하루에 많아야 {@code capacity + refillPerMinute × 1440}번이다
     */
    record Limit(int capacity, int refillPerMinute) {

        Limit {
            if (capacity < 1 || refillPerMinute < 1) {
                throw new IllegalArgumentException(
                        "tripcanvas.rate-limit: capacity와 refill-per-minute는 1 이상이다.");
            }
        }

        /** 한 번이 다시 채워지는 시간. */
        long nanosPerCall() {
            return 60_000_000_000L / refillPerMinute;
        }
    }
}
