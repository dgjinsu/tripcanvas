package com.tripcanvas.api.limit;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 호출 제한 설정({@code tripcanvas.rate-limit}, 결정 0045).
 *
 * @param places 장소 검색, 주소 찾기, 가까운 역
 * @param routes 이동 시간
 * @param preview 후보 미리보기
 * @param photoUpload 사진 올리기
 * @param invite 초대 확인과 입장
 * @param recap 여행 기록 보기
 * @param recapPhoto 여행 기록의 사진
 * @param placeExtract 붙여 넣은 글에서 AI로 장소 이름 뽑기(결정 0081)
 */
@ConfigurationProperties("tripcanvas.rate-limit")
record RateLimitProperties(Rules places, Rules routes, Rules preview, Rules photoUpload, Rules invite, Rules recap,
        Rules recapPhoto, Rules placeExtract) {

    RateLimitProperties {
        if (places == null || routes == null || preview == null || photoUpload == null || invite == null
                || recap == null || recapPhoto == null || placeExtract == null) {
            throw new IllegalArgumentException("tripcanvas.rate-limit: places, routes, preview, photo-upload, invite,"
                    + " recap, recap-photo, place-extract를 모두 정한다.");
        }
    }

    Rules of(RateLimitGroup group) {
        return switch (group) {
            case PLACES -> places;
            case ROUTES -> routes;
            case PREVIEW -> preview;
            case PHOTO_UPLOAD -> photoUpload;
            case INVITE -> invite;
            case RECAP -> recap;
            case RECAP_PHOTO -> recapPhoto;
            case PLACE_EXTRACT -> placeExtract;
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
     * 한 사람이나 한 주소가 부를 수 있는 양. 다시 채우는 빠르기는 1분이나 하루 가운데 하나로 정한다.
     *
     * @param capacity 쉬었다가 한꺼번에 부를 수 있는 횟수
     * @param refillPerMinute 1분마다 다시 채워지는 횟수. 하루에 많아야 {@code capacity + refillPerMinute × 1440}번이다
     * @param refillPerDay 하루에 다시 채워지는 횟수. 1분에 한 번보다 느리게 채울 때 쓴다(결정 0081).
     *     하루에 많아야 {@code capacity + refillPerDay}번이다
     */
    record Limit(int capacity, Integer refillPerMinute, Integer refillPerDay) {

        private static final long MINUTE_NANOS = 60_000_000_000L;
        private static final long DAY_NANOS = MINUTE_NANOS * 60 * 24;

        Limit {
            if (capacity < 1) {
                throw new IllegalArgumentException("tripcanvas.rate-limit: capacity는 1 이상이다.");
            }
            if ((refillPerMinute == null) == (refillPerDay == null)) {
                throw new IllegalArgumentException(
                        "tripcanvas.rate-limit: refill-per-minute와 refill-per-day 가운데 하나만 정한다.");
            }
            int refill = refillPerMinute != null ? refillPerMinute : refillPerDay;
            if (refill < 1) {
                throw new IllegalArgumentException(
                        "tripcanvas.rate-limit: refill-per-minute와 refill-per-day는 1 이상이다.");
            }
        }

        /** 1분마다 {@code refillPerMinute}번씩 다시 채운다. */
        static Limit perMinute(int capacity, int refillPerMinute) {
            return new Limit(capacity, refillPerMinute, null);
        }

        /** 하루에 {@code refillPerDay}번씩 다시 채운다. */
        static Limit perDay(int capacity, int refillPerDay) {
            return new Limit(capacity, null, refillPerDay);
        }

        /** 한 번이 다시 채워지는 시간. */
        long nanosPerCall() {
            return refillPerMinute != null ? MINUTE_NANOS / refillPerMinute : DAY_NANOS / refillPerDay;
        }

        /** 하루 동안 많아야 부를 수 있는 횟수. 처음에 가득 찬 채로 시작해 하루 내내 다시 찬다. */
        long maxPerDay() {
            return capacity + DAY_NANOS / nanosPerCall();
        }
    }
}
