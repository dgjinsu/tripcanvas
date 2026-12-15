package com.tripcanvas.api.preview;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.preview.PastedText.Link;
import com.tripcanvas.api.preview.PastedText.Name;
import java.net.URI;
import org.jsoup.Jsoup;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 붙여넣기 나누기, 주소 다듬기, 카카오맵 링크, Open Graph 읽기. 서버 없이 도는 순수 함수다. */
class PastedTextTest {

    @Test
    @DisplayName("줄마다 링크와 장소 이름으로 나누고, 빈 줄과 목록 표시를 지우고, 같은 것은 한 번만 남긴다")
    void splitsLines() {
        String text = """
                  https://blog.example.com/post/1
                - 해운대 암소갈비집
                \t
                2. 국제시장
                • 감천문화마을
                [네이버 지도] 광안리 https://naver.me/abc 와 https://map.example.com/x?y=1.
                국제시장
                https://blog.example.com/post/1
                2.5 커피
                (위키) https://ko.wikipedia.org/wiki/부산_(도시))
                -
                """;

        assertThat(PastedText.split(text)).containsExactly(
                new Link("https://blog.example.com/post/1", "https://blog.example.com/post/1"),
                new Name("- 해운대 암소갈비집", "해운대 암소갈비집"),
                new Name("2. 국제시장", "국제시장"),
                new Name("• 감천문화마을", "감천문화마을"),
                new Link("[네이버 지도] 광안리 https://naver.me/abc 와 https://map.example.com/x?y=1.",
                        "https://naver.me/abc"),
                new Link("[네이버 지도] 광안리 https://naver.me/abc 와 https://map.example.com/x?y=1.",
                        "https://map.example.com/x?y=1"),
                new Name("2.5 커피", "2.5 커피"),
                new Link("(위키) https://ko.wikipedia.org/wiki/부산_(도시))", "https://ko.wikipedia.org/wiki/부산_(도시)"));
    }

    @Test
    @DisplayName("Windows 줄바꿈과 대문자 스킴도 나눈다")
    void crlfAndUpperCase() {
        assertThat(PastedText.split("HTTPS://Example.com/A\r\n해운대\r\n")).containsExactly(
                new Link("HTTPS://Example.com/A", "HTTPS://Example.com/A"),
                new Name("해운대", "해운대"));
    }

    @Test
    @DisplayName("주소 다듬기: 스킴·호스트 소문자, 기본 포트와 조각 빼기, 한글 인코딩. 사용자 정보와 http(s) 밖은 받지 않는다")
    void normalizesUrls() {
        assertThat(LinkUrls.parse("HTTPS://Blog.Example.COM:443/Post?A=1#top"))
                .hasToString("https://blog.example.com/Post?A=1");
        assertThat(LinkUrls.parse("http://example.com")).hasToString("http://example.com/");
        assertThat(LinkUrls.parse("http://example.com:8080/x")).hasToString("http://example.com:8080/x");
        assertThat(LinkUrls.parse("https://ko.wikipedia.org/wiki/부산"))
                .hasToString("https://ko.wikipedia.org/wiki/%EB%B6%80%EC%82%B0");
        assertThat(LinkUrls.parse("http://[::1]:8080/")).hasToString("http://[::1]:8080/");
        assertThat(LinkUrls.parse("https://user:pw@example.com/")).isNull();
        assertThat(LinkUrls.parse("https://example.com@127.0.0.1/")).isNull();
        assertThat(LinkUrls.parse("ftp://example.com/")).isNull();
        assertThat(LinkUrls.parse("https:///nohost")).isNull();
        assertThat(LinkUrls.parse("https://exa mple.com/")).isNull();
        assertThat(LinkUrls.parse("https://example.com/" + "a".repeat(2000))).isNull();
    }

    @Test
    @DisplayName("카카오맵 링크를 알아보고 장소 id를 꺼낸다")
    void kakaoMapLinks() {
        assertKakao("https://place.map.kakao.com/26338954", "26338954");
        assertKakao("http://place.map.kakao.com/m/26338954/", "26338954");
        assertKakao("https://m.place.map.kakao.com/26338954", "26338954");
        assertKakao("https://place.map.kakao.com/home", null);
        assertKakao("https://kko.to/AbCd123", null);
        assertKakao("https://map.kakao.com/?itemId=8132917", "8132917");
        assertKakao("https://map.kakao.com/link/map/8132917", "8132917");
        assertKakao("https://map.kakao.com/link/map/해운대,35.1,129.1", null);
        assertKakao("https://m.map.kakao.com/actions/searchView?q=x", null);

        assertThat(KakaoMapLinks.isKakaoMap(URI.create("https://kakao.com/"))).isFalse();
        assertThat(KakaoMapLinks.isKakaoMap(URI.create("https://notmap.kakao.com/"))).isFalse();
        assertThat(KakaoMapLinks.isKakaoMap(URI.create("https://place.map.kakao.com.evil.example/1"))).isFalse();
    }

    private static void assertKakao(String url, String placeId) {
        URI uri = LinkUrls.parse(url);
        assertThat(KakaoMapLinks.isKakaoMap(uri)).as(url).isTrue();
        assertThat(KakaoMapLinks.placeId(uri)).as(url).isEqualTo(placeId);
    }

    @Test
    @DisplayName("Open Graph를 먼저, 없으면 트위터 카드와 title·description을 읽는다. 상대 사진 주소는 절대 주소로 바꾼다")
    void readsOpenGraph() {
        var og = OpenGraph.read(Jsoup.parse("""
                <html><head>
                  <title>문서 제목</title>
                  <meta property="OG:TITLE" content="  해운대
                     오션뷰 호텔 ">
                  <meta property="og:description" content="바다가 보이는 방">
                  <meta property="og:image" content="/img/main.jpg">
                  <meta name="twitter:title" content="트위터 제목">
                </head></html>
                """, "https://hotel.example.com/rooms/1"));
        assertThat(og).isEqualTo(new OpenGraph.Page(
                "해운대 오션뷰 호텔", "바다가 보이는 방", "https://hotel.example.com/img/main.jpg"));

        var fallback = OpenGraph.read(Jsoup.parse("""
                <html><head>
                  <title> 그냥 제목 </title>
                  <meta name="description" content="메타 설명">
                  <meta name="twitter:image" content="https://cdn.example.com/a.png">
                  <meta property="og:image" content="javascript:alert(1)">
                </head></html>
                """, "https://example.com/"));
        assertThat(fallback).isEqualTo(new OpenGraph.Page("그냥 제목", "메타 설명", "https://cdn.example.com/a.png"));

        var empty = OpenGraph.read(Jsoup.parse("<html><body>본문만</body></html>", "https://example.com/"));
        assertThat(empty).isEqualTo(new OpenGraph.Page(null, null, null));

        var longTitle = OpenGraph.read(Jsoup.parse(
                "<meta property=\"og:title\" content=\"" + "가".repeat(250) + "\">", "https://example.com/"));
        assertThat(longTitle.title()).hasSize(OpenGraph.MAX_TITLE);
    }
}
