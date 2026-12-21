package com.tripcanvas.api.trip;

import com.tripcanvas.api.participant.Participant;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToOne;
import jakarta.persistence.Table;
import java.time.LocalDate;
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

    /** 만든 사람. 여행과 참여자를 저장한 뒤 채운다. */
    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "created_by")
    private Participant createdBy;

    protected Trip() {
    }

    public Trip(String title, LocalDate startDate, LocalDate endDate, String region, String country) {
        this.title = title;
        this.startDate = startDate;
        this.endDate = endDate;
        this.region = region;
        this.country = country;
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

    /**
     * 제목, 기간, 지역, 나라를 바꾼다. 핀과 동선은 Day 번호로 붙어 있어서 날짜만 함께 밀린다(결정 0033).
     * 나라가 {@code null}이면 그대로 둔다. 나라를 모르는 옛 화면이 고쳐도 해외 여행이 국내로 돌아가지 않는다(결정 0088).
     */
    public void update(String title, LocalDate startDate, LocalDate endDate, String region, String country) {
        this.title = title;
        this.startDate = startDate;
        this.endDate = endDate;
        this.region = region;
        if (country != null) {
            this.country = country;
        }
    }

    public Participant getCreatedBy() {
        return createdBy;
    }

    public void setCreatedBy(Participant createdBy) {
        this.createdBy = createdBy;
    }
}
