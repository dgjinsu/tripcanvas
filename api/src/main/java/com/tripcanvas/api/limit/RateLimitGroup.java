package com.tripcanvas.api.limit;

/** 호출 수를 함께 세는 묶음. 묶음마다 값은 {@code tripcanvas.rate-limit}에 있다. */
public enum RateLimitGroup {
    /** 카카오 로컬 API를 부르는 장소 검색, 주소 찾기, 가까운 역. */
    PLACES("places"),
    /** 해외 장소 검색과 주소 찾기(결정 0087). 무료 공용 서버라 카카오보다 훨씬 적게 부른다. */
    WORLD_PLACES("world-places"),
    /** 카카오 길찾기를 부르는 이동 시간. 하루 무료 건수가 장소 API의 100분의 1이라 따로 센다(결정 0050). */
    ROUTES("routes"),
    /** 바깥 페이지를 읽는 후보 미리보기. 한 번에 링크 20개까지 읽는다. */
    PREVIEW("preview"),
    /** 사진 올리기. */
    PHOTO_UPLOAD("photo-upload"),
    /** 로그인 없이 부르는 초대 확인과 입장. */
    INVITE("invite"),
    /** 로그인 없이 부르는 여행 기록 보기(결정 0082). */
    RECAP("recap"),
    /** 로그인 없이 부르는 여행 기록의 사진. 기록 한 장에 12장까지라 기록 보기보다 넉넉하다(결정 0082). */
    RECAP_PHOTO("recap-photo"),
    /** 가계부의 오늘 기준 환율(결정 0094). 서버가 한 시간 두지만, 바깥을 부를 수 있어 따로 센다. */
    EXCHANGE_RATES("exchange-rates");

    private final String label;

    RateLimitGroup(String label) {
        this.label = label;
    }

    /** 설정과 지표에 쓰는 이름. */
    String label() {
        return label;
    }
}
