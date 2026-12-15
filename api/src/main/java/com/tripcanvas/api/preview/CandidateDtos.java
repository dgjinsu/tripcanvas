package com.tripcanvas.api.preview;

import java.util.List;

/** {@code POST /api/trips/{id}/candidates/preview}의 요청·응답 모양(docs/architecture.md 'API > M4'). */
public final class CandidateDtos {

    private CandidateDtos() {
    }

    /** 붙여 넣은 글. 10,000자까지다. */
    public record PreviewRequest(String text) {
    }

    /** 나눈 후보. 붙여 넣은 순서대로다. */
    public record PreviewResponse(List<Candidate> candidates) {
    }

    /** 후보 줄의 종류. */
    public enum Kind {
        /** 장소 이름 줄. */
        NAME,
        /** 읽으려 한 링크. 결과는 {@code status}에 있다. */
        LINK,
        /** 카카오맵 링크. 읽지 않는다(결정 0007). */
        KAKAO_MAP
    }

    /** 링크를 읽은 결과. {@code LINK}에만 있다. */
    public enum LinkStatus {
        /** 읽었다. 제목·설명·사진은 페이지에 없으면 비어 있다. */
        OK,
        /** 3초 안에 못 읽었거나, 2xx가 아니거나, HTML이 아니거나, 주소가 잘못됐다. 링크만 남긴다. */
        FAILED,
        /** 주소가 내부망으로 풀려 연결하지 않았다. 리다이렉트로 옮긴 주소도 같다. */
        BLOCKED
    }

    /**
     * 후보 하나. 종류마다 채우는 필드가 다르고, 나머지는 {@code null}이다.
     *
     * @param kind 종류
     * @param line 이 후보가 나온 줄. 앞뒤 공백만 지웠다
     * @param name {@code NAME}: 목록 표시를 뗀 장소 이름
     * @param url {@code LINK}, {@code KAKAO_MAP}: 붙여 넣은 링크
     * @param kakaoPlaceId {@code KAKAO_MAP}: 링크 안의 카카오 장소 id. 짧은 링크({@code kko.to})면 {@code null}이다
     * @param status {@code LINK}: 읽은 결과
     * @param title {@code LINK}이고 {@code OK}: 제목. 200자까지
     * @param description {@code LINK}이고 {@code OK}: 설명. 300자까지
     * @param imageUrl {@code LINK}이고 {@code OK}: 대표 사진의 원본 주소. 복사하지 않는다
     */
    public record Candidate(
            Kind kind,
            String line,
            String name,
            String url,
            String kakaoPlaceId,
            LinkStatus status,
            String title,
            String description,
            String imageUrl) {

        static Candidate name(String line, String name) {
            return new Candidate(Kind.NAME, line, name, null, null, null, null, null, null);
        }

        static Candidate kakaoMap(String line, String url, String placeId) {
            return new Candidate(Kind.KAKAO_MAP, line, null, url, placeId, null, null, null, null);
        }

        static Candidate link(String line, String url, OpenGraph.Page page) {
            return new Candidate(Kind.LINK, line, null, url, null, LinkStatus.OK,
                    page.title(), page.description(), page.imageUrl());
        }

        static Candidate link(String line, String url, LinkStatus status) {
            return new Candidate(Kind.LINK, line, null, url, null, status, null, null, null);
        }
    }
}
