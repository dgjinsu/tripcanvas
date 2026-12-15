package com.tripcanvas.api.preview;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 읽은 링크 미리보기를 하루 동안 둔다(결정 0022). 테이블은 {@code link_preview}다(V3).
 *
 * <p>행 하나를 통째로 넣고 빼기만 하므로 엔티티 없이 SQL로 다룬다. 두 요청이 같은 링크를 동시에 읽어도
 * {@code on conflict}로 나중 값이 덮어써서 오류가 나지 않는다.
 */
@Component
class LinkPreviewCache {

    private static final Logger log = LoggerFactory.getLogger(LinkPreviewCache.class);

    private final JdbcClient jdbc;
    private final Duration ttl;

    LinkPreviewCache(JdbcClient jdbc, LinkPreviewProperties properties) {
        this.jdbc = jdbc;
        this.ttl = properties.cacheTtl();
    }

    /** 하루 안에 읽은 미리보기. 없거나 오래됐으면 비어 있다. */
    Optional<OpenGraph.Page> find(String url) {
        return jdbc.sql("""
                        select title, description, image_url
                          from link_preview
                         where url = :url and fetched_at > :since
                        """)
                .param("url", url)
                .param("since", Timestamp.from(Instant.now().minus(ttl)))
                .query((rs, row) -> new OpenGraph.Page(
                        rs.getString("title"), rs.getString("description"), rs.getString("image_url")))
                .optional();
    }

    void save(String url, OpenGraph.Page page) {
        jdbc.sql("""
                        insert into link_preview (url, title, description, image_url, fetched_at)
                        values (:url, :title, :description, :imageUrl, :fetchedAt)
                        on conflict (url) do update
                           set title = excluded.title,
                               description = excluded.description,
                               image_url = excluded.image_url,
                               fetched_at = excluded.fetched_at
                        """)
                .param("url", url)
                .param("title", page.title())
                .param("description", page.description())
                .param("imageUrl", page.imageUrl())
                .param("fetchedAt", Timestamp.from(Instant.now()))
                .update();
    }

    /** 하루가 지난 행을 지운다. 지우기 전에도 {@link #find}는 오래된 행을 쓰지 않는다. */
    @Scheduled(initialDelayString = "PT1M", fixedDelayString = "PT1H")
    void deleteExpired() {
        int deleted = jdbc.sql("delete from link_preview where fetched_at <= :since")
                .param("since", Timestamp.from(Instant.now().minus(ttl)))
                .update();
        if (deleted > 0) {
            log.info("오래된 링크 미리보기 {}개를 지웠다", deleted);
        }
    }
}
