package com.tripcanvas.api.preview;

import com.tripcanvas.api.preview.CandidateDtos.Candidate;
import com.tripcanvas.api.preview.CandidateDtos.LinkStatus;
import com.tripcanvas.api.preview.LinkFetcher.Cancellation;
import com.tripcanvas.api.preview.LinkFetcher.Outcome;
import com.tripcanvas.api.preview.PastedText.Link;
import com.tripcanvas.api.preview.PastedText.Name;
import com.tripcanvas.api.preview.PastedText.Piece;
import java.net.URI;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;

/**
 * 붙여 넣은 조각을 후보 카드로 바꾼다. 아무것도 저장하지 않는다. 링크 미리보기 캐시만 채운다.
 *
 * <ul>
 *   <li>카카오맵 링크는 읽지 않고 장소 id만 꺼낸다(결정 0007).
 *   <li>하루 안에 읽은 링크는 캐시에서 꺼낸다(결정 0022).
 *   <li>나머지 링크는 한꺼번에 읽는다. 요청을 받은 때부터 {@code timeout}이 지나면 못 읽은 링크는 {@code FAILED}다.
 *   <li>읽기에 성공한 링크만 캐시에 넣는다.
 * </ul>
 */
@Service
class LinkPreviewService implements DisposableBean {

    private static final Logger log = LoggerFactory.getLogger(LinkPreviewService.class);

    private final LinkFetcher fetcher;
    private final LinkPreviewCache cache;
    private final Duration timeout;
    private final ExecutorService executor =
            Executors.newThreadPerTaskExecutor(Thread.ofVirtual().name("link-preview-", 0).factory());

    LinkPreviewService(LinkFetcher fetcher, LinkPreviewCache cache, LinkPreviewProperties properties) {
        this.fetcher = fetcher;
        this.cache = cache;
        this.timeout = properties.timeout();
    }

    List<Candidate> preview(List<Piece> pieces) {
        long deadline = System.nanoTime() + timeout.toNanos();
        Map<String, Reading> readings = new HashMap<>();
        List<Slot> slots = new ArrayList<>();
        for (Piece piece : pieces) {
            slots.add(switch (piece) {
                case Name name -> Slot.done(Candidate.name(name.line(), name.name()));
                case Link link -> link(link, readings);
            });
        }
        List<Candidate> candidates = new ArrayList<>(slots.size());
        for (Slot slot : slots) {
            candidates.add(slot.candidate() != null ? slot.candidate()
                    : toCandidate(slot.link(), slot.reading().await(deadline)));
        }
        return candidates;
    }

    private Slot link(Link link, Map<String, Reading> readings) {
        URI uri = LinkUrls.parse(link.url());
        if (uri == null) {
            return Slot.done(Candidate.link(link.line(), link.url(), LinkStatus.FAILED));
        }
        if (KakaoMapLinks.isKakaoMap(uri)) {
            return Slot.done(Candidate.kakaoMap(link.line(), link.url(), KakaoMapLinks.placeId(uri)));
        }
        String key = uri.toString();
        Reading reading = readings.get(key);
        if (reading == null) {
            var cached = cache.find(key);
            if (cached.isPresent()) {
                return Slot.done(Candidate.link(link.line(), link.url(), cached.get()));
            }
            reading = start(key, uri);
            readings.put(key, reading);
        }
        return new Slot(null, link, reading);
    }

    private Reading start(String key, URI uri) {
        Cancellation cancellation = new Cancellation();
        Future<Outcome> future = executor.submit(() -> fetcher.fetch(uri, cancellation));
        return new Reading(key, future, cancellation);
    }

    private Candidate toCandidate(Link link, Outcome outcome) {
        return switch (outcome) {
            case Outcome.Read read -> Candidate.link(link.line(), link.url(), read.page());
            case Outcome.KakaoMap kakao ->
                    Candidate.kakaoMap(link.line(), link.url(), KakaoMapLinks.placeId(kakao.target()));
            case Outcome.Blocked blocked -> Candidate.link(link.line(), link.url(), LinkStatus.BLOCKED);
            case Outcome.Failed failed -> {
                log.debug("링크 미리보기 실패: {}", failed.reason());
                yield Candidate.link(link.line(), link.url(), LinkStatus.FAILED);
            }
        };
    }

    @Override
    public void destroy() {
        executor.shutdownNow();
    }

    /** 응답의 한 자리. 바로 정했거나, 읽기를 기다린다. */
    private record Slot(Candidate candidate, Link link, Reading reading) {

        static Slot done(Candidate candidate) {
            return new Slot(candidate, null, null);
        }
    }

    /** 링크 하나를 읽는 중. 같은 링크가 여러 번 나와도 한 번만 읽는다. */
    private final class Reading {

        private final String key;
        private final Future<Outcome> future;
        private final Cancellation cancellation;
        private Outcome outcome;

        Reading(String key, Future<Outcome> future, Cancellation cancellation) {
            this.key = key;
            this.future = future;
            this.cancellation = cancellation;
        }

        Outcome await(long deadline) {
            if (outcome != null) {
                return outcome;
            }
            try {
                outcome = future.get(Math.max(0, deadline - System.nanoTime()), TimeUnit.NANOSECONDS);
            } catch (TimeoutException e) {
                cancellation.cancel();
                future.cancel(true);
                outcome = new Outcome.Failed("timeout");
            } catch (ExecutionException e) {
                outcome = new Outcome.Failed(e.getCause() == null ? "error" : e.getCause().getClass().getSimpleName());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                cancellation.cancel();
                outcome = new Outcome.Failed("interrupted");
            }
            if (outcome instanceof Outcome.Read read) {
                save(read.page());
            }
            return outcome;
        }

        private void save(OpenGraph.Page page) {
            try {
                cache.save(key, page);
            } catch (DataAccessException e) {
                // 캐시에 못 넣어도 이번 응답은 돌려준다. 다음에 다시 읽는다.
                log.warn("링크 미리보기 캐시 저장 실패: {}", e.getClass().getSimpleName());
            }
        }
    }
}
