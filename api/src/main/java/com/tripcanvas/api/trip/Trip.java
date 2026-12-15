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

    /** 만든 사람. 여행과 참여자를 저장한 뒤 채운다. */
    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "created_by")
    private Participant createdBy;

    protected Trip() {
    }

    public Trip(String title, LocalDate startDate, LocalDate endDate, String region) {
        this.title = title;
        this.startDate = startDate;
        this.endDate = endDate;
        this.region = region;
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

    /** 제목, 기간, 지역을 바꾼다. 핀과 동선은 Day 번호로 붙어 있어서 날짜만 함께 밀린다(결정 0033). */
    public void update(String title, LocalDate startDate, LocalDate endDate, String region) {
        this.title = title;
        this.startDate = startDate;
        this.endDate = endDate;
        this.region = region;
    }

    public Participant getCreatedBy() {
        return createdBy;
    }

    public void setCreatedBy(Participant createdBy) {
        this.createdBy = createdBy;
    }
}
