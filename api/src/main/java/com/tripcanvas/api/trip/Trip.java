package com.tripcanvas.api.trip;

import com.tripcanvas.api.participant.Participant;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.hibernate.annotations.UuidGenerator;

/** 여행. 핀과 동선은 여기 없고 Yjs 문서 {@code trip:{id}}에 있다. */
@Entity
@Table(name = "trip")
public class Trip {

    @Id
    @UuidGenerator(style = UuidGenerator.Style.VERSION_7)
    private UUID id;

    @Column(nullable = false, length = 100)
    private String title;

    @Column(name = "start_date", nullable = false)
    private LocalDate startDate;

    @Column(name = "end_date", nullable = false)
    private LocalDate endDate;

    @Column(nullable = false, length = 50)
    private String region;

    /** 여행하는 나라(ISO 3166-1 alpha-2). {@link Countries#DOMESTIC}이면 국내 여행이다(결정 0088). */
    @Column(nullable = false, length = 2)
    private String country;

    /** 여행 설정에서 고른 IANA 시간대. 고르지 않았으면 {@code null}이다(결정 0095). */
    @Column(name = "time_zone", length = TimeZones.MAX_LENGTH)
    private String timeZone;

    /** 만든 사람이 보관한 시각. 보관하지 않았으면 {@code null}이다(결정 0108). */
    @Column(name = "archived_at")
    private Instant archivedAt;

    /** 만든 사람. 여행과 참여자를 저장한 뒤 채운다. */
    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "created_by")
    private Participant createdBy;

    protected Trip() {
    }

    public Trip(String title, LocalDate startDate, LocalDate endDate, String region, String country) {
        this(title, startDate, endDate, region, country, null);
    }

    public Trip(String title, LocalDate startDate, LocalDate endDate, String region, String country,
            String timeZone) {
        this.title = title;
        this.startDate = startDate;
        this.endDate = endDate;
        this.region = region;
        this.country = country;
        this.timeZone = timeZone;
    }

    public UUID getId() {
        return id;
    }

    public String getTitle() {
        return title;
    }

    public LocalDate getStartDate() {
        return startDate;
    }

    public LocalDate getEndDate() {
        return endDate;
    }

    public String getRegion() {
        return region;
    }

    public String getCountry() {
        return country;
    }

    public String getTimeZone() {
        return timeZone;
    }

    public Instant getArchivedAt() {
        return archivedAt;
    }

    /**
     * 보관한다(결정 0108). 이미 보관했으면 처음 보관한 시각을 그대로 둔다.
     * DB가 마이크로초까지 담으므로 거기서 자른다. 응답과 다시 읽은 값이 같다.
     */
    public void archive(Instant now) {
        if (archivedAt == null) {
            archivedAt = now.truncatedTo(ChronoUnit.MICROS);
        }
    }

    /** 보관을 되돌린다. 보관하지 않은 여행이면 그대로다. */
    public void unarchive() {
        archivedAt = null;
    }

    /**
     * 제목, 기간, 지역, 나라, 시간대를 바꾼다. 핀과 동선은 Day 번호로 붙어 있어서 날짜만 함께 밀린다(결정 0033).
     * 나라가 {@code null}이면 그대로 둔다. 나라를 모르는 옛 화면이 고쳐도 해외 여행이 국내로 돌아가지 않는다(결정 0088).
     * 시간대가 {@code null}이면 그대로 둔다. 다만 나라가 바뀌면 지운다. 고른 시간대는 그 나라의 것이다(결정 0095).
     */
    public void update(String title, LocalDate startDate, LocalDate endDate, String region, String country,
            String timeZone) {
        boolean countryChanged = country != null && !country.equals(this.country);
        this.title = title;
        this.startDate = startDate;
        this.endDate = endDate;
        this.region = region;
        if (country != null) {
            this.country = country;
        }
        if (timeZone != null) {
            this.timeZone = timeZone;
        } else if (countryChanged) {
            this.timeZone = null;
        }
    }

    public Participant getCreatedBy() {
        return createdBy;
    }

    public void setCreatedBy(Participant createdBy) {
        this.createdBy = createdBy;
    }
}
