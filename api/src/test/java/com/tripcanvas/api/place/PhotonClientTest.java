package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import java.time.Duration;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 서버 없이 보는 Photon 대행의 규칙(결정 0087). */
class PhotonClientTest {

    @Test
    @DisplayName("주소가 비어 있으면 부르지 않고 502 WORLD_SEARCH_UNAVAILABLE이다. 키가 없어도 서버는 뜬다")
    void disabledWhenBaseUrlBlank() {
        for (String blank : new String[] {null, "", "   "}) {
            PhotonClient client = new PhotonClient(new PhotonProperties(blank, Duration.ofSeconds(3)));
            assertThatThrownBy(() -> client.search("ramen", null))
                    .isInstanceOfSatisfying(ApiException.class,
                            e -> assertThat(e.code()).isEqualTo(ErrorCode.WORLD_SEARCH_UNAVAILABLE));
            assertThatThrownBy(() -> client.address(1, 2))
                    .isInstanceOfSatisfying(ApiException.class,
                            e -> assertThat(e.code()).isEqualTo(ErrorCode.WORLD_SEARCH_UNAVAILABLE));
        }
    }

    @Test
    @DisplayName("OSM id는 node·way·relation과 양수만 받는다")
    void osmId() {
        assertThat(PhotonClient.osmId("N", 1L)).isEqualTo("node/1");
        assertThat(PhotonClient.osmId("W", 22L)).isEqualTo("way/22");
        assertThat(PhotonClient.osmId("R", 333L)).isEqualTo("relation/333");
        assertThat(PhotonClient.osmId("X", 1L)).isNull();
        assertThat(PhotonClient.osmId("N", 0L)).isNull();
        assertThat(PhotonClient.osmId("N", -5L)).isNull();
        assertThat(PhotonClient.osmId(null, 1L)).isNull();
        assertThat(PhotonClient.osmId("N", null)).isNull();
    }

    @Test
    @DisplayName("OSM 종류는 키=값, 키 순서로 한국어 이름을 찾고 모르면 null이다")
    void categories() {
        assertThat(OsmCategories.label("amenity", "cafe")).isEqualTo("카페");
        assertThat(OsmCategories.label("tourism", "hotel")).isEqualTo("숙소");
        assertThat(OsmCategories.label("shop", "bakery")).isEqualTo("가게");
        assertThat(OsmCategories.label("amenity", "bench")).isNull();
        assertThat(OsmCategories.label(null, "cafe")).isNull();
    }
}
