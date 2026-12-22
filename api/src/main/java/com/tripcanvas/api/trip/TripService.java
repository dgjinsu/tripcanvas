package com.tripcanvas.api.trip;

import com.tripcanvas.api.auth.KakaoAccount;
import com.tripcanvas.api.auth.ParticipantToken;
import com.tripcanvas.api.auth.ParticipantTokens;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.Invite;
import com.tripcanvas.api.invite.InviteCodes;
import com.tripcanvas.api.invite.InviteRepository;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.participant.Participant;
import com.tripcanvas.api.participant.ParticipantColor;
import com.tripcanvas.api.participant.ParticipantRepository;
import com.tripcanvas.api.participant.ParticipantResponse;
import com.tripcanvas.api.participant.RealtimeAccessNotifier;
import com.tripcanvas.api.photo.PhotoCleanup;
import com.tripcanvas.api.push.PushSubscriptions;
import com.tripcanvas.api.trip.TripDtos.TripRequest;
import com.tripcanvas.api.trip.TripDtos.CreateTripResponse;
import com.tripcanvas.api.trip.TripDtos.InviteCodesResponse;
import com.tripcanvas.api.trip.TripDtos.MyTrip;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@EnableConfigurationProperties(TripProperties.class)
public class TripService {

    private final TripRepository trips;
    private final TripSummaryRepository summaries;
    private final ParticipantRepository participants;
    private final InviteRepository invites;
    private final ParticipantTokens tokens;
    private final RealtimeAccessNotifier realtime;
    private final PhotoCleanup photoCleanup;
    private final PushSubscriptions pushSubscriptions;
    private final JdbcClient jdbc;
    private final int maxPerOwner;

    TripService(TripRepository trips, TripSummaryRepository summaries, ParticipantRepository participants,
            InviteRepository invites, ParticipantTokens tokens, RealtimeAccessNotifier realtime,
            PhotoCleanup photoCleanup, PushSubscriptions pushSubscriptions, JdbcClient jdbc, TripProperties properties) {
        this.trips = trips;
        this.summaries = summaries;
        this.participants = participants;
        this.invites = invites;
        this.tokens = tokens;
        this.realtime = realtime;
        this.photoCleanup = photoCleanup;
        this.pushSubscriptions = pushSubscriptions;
        this.jdbc = jdbc;
        this.maxPerOwner = properties.maxPerOwner();
    }

    /** 여행, 만든 사람의 참여자 행, 편집용·보기용 초대를 함께 만들고 편집 권한 토큰을 준다. */
    @Transactional
    public CreateTripResponse create(KakaoAccount me, TripRequest request) {
        requireRoomForTrip(me);
        String country = request.country() == null ? Countries.DOMESTIC : request.country();
        Trip trip = trips.save(new Trip(request.title(), request.startDate(), request.endDate(), request.region(),
                country, request.timeZone()));
        Participant owner = participants.save(new Participant(trip, me.nickname(), ParticipantColor.OWNER, me.id(),
                InviteRole.EDIT));
        // 여행과 만든 사람은 서로를 가리킨다. 둘 다 저장한 뒤 채운다(api/CLAUDE.md 'DB').
        trip.setCreatedBy(owner);
        invites.save(new Invite(trip, InviteCodes.generate(), InviteRole.EDIT, null));
        invites.save(new Invite(trip, InviteCodes.generate(), InviteRole.VIEW, null));
        String token = tokens.issue(owner.getId(), trip.getId(), InviteRole.EDIT);
        return new CreateTripResponse(TripResponse.of(trip), token);
    }

    /** 내가 만든 여행. 최근에 만든 것부터. 장소 수는 {@code trip_summary}에서 읽는다. 내보낸 참여자는 뺀다. */
    @Transactional(readOnly = true)
    public List<MyTrip> listMine(KakaoAccount me) {
        List<Trip> mine = trips.findAllCreatedBy(me.id());
        if (mine.isEmpty()) {
            return List.of();
        }
        List<UUID> ids = mine.stream().map(Trip::getId).toList();
        Map<UUID, Integer> pinCounts = summaries.findByTripIdIn(ids).stream()
                .collect(Collectors.toMap(TripSummary::getTripId, TripSummary::getPinCount));
        Map<UUID, List<Participant>> people = participants.findByTrip_IdInAndRemovedAtIsNullOrderByIdAsc(ids).stream()
                .collect(Collectors.groupingBy(participant -> participant.getTrip().getId()));
        return mine.stream()
                .map(trip -> MyTrip.of(trip, pinCounts.getOrDefault(trip.getId(), 0),
                        ParticipantResponse.listOf(people.getOrDefault(trip.getId(), List.of()),
                                trip.getCreatedBy())))
                .toList();
    }

    /** 만든 사람의 참여자 토큰을 다시 발급한다. */
    @Transactional(readOnly = true)
    public String reissueOwnerToken(KakaoAccount me, UUID tripId) {
        Trip trip = ownedTrip(me, tripId);
        return tokens.issue(trip.getCreatedBy().getId(), trip.getId(), InviteRole.EDIT);
    }

    /** 편집용·보기용 초대 코드. 권한마다 만료되지 않은 가장 최근 것을 준다. 없으면 null이다. */
    @Transactional(readOnly = true)
    public InviteCodesResponse inviteCodes(KakaoAccount me, UUID tripId) {
        ownedTrip(me, tripId);
        return currentCodes(tripId, Instant.now());
    }

    /**
     * 이 권한의 링크를 새로 만든다. 이전 링크는 지금 만료된다(결정 0036).
     * 이미 들어온 사람의 토큰은 그대로 쓴다.
     */
    @Transactional
    public InviteCodesResponse renewInvite(KakaoAccount me, UUID tripId, InviteRole role) {
        Trip trip = ownedTrip(me, tripId);
        Instant now = Instant.now();
        expireOpenInvites(tripId, role, now);
        invites.save(new Invite(trip, InviteCodes.generate(), role, null));
        return currentCodes(tripId, now);
    }

    /** 이 권한의 링크를 닫는다. 새로 만들 때까지 그 권한으로는 들어올 수 없다(결정 0036). */
    @Transactional
    public InviteCodesResponse closeInvite(KakaoAccount me, UUID tripId, InviteRole role) {
        ownedTrip(me, tripId);
        Instant now = Instant.now();
        expireOpenInvites(tripId, role, now);
        return currentCodes(tripId, now);
    }

    /**
     * 참여자를 내보낸다(결정 0036). 행은 지우지 않고 내보낸 시각만 적는다.
     * 그 사람의 토큰은 API 서버가 바로 거절하고, 실시간 서버는 알림을 받아 연결을 닫는다.
     * 그 사람이 켠 기기 알림은 지운다(결정 0092).
     */
    @Transactional
    public void removeParticipant(KakaoAccount me, UUID tripId, UUID participantId) {
        Trip trip = ownedTrip(me, tripId);
        Participant participant = participants.findByIdAndTrip_IdAndRemovedAtIsNull(participantId, tripId)
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "이 여행의 참여자가 아니다."));
        if (participant.getId().equals(trip.getCreatedBy().getId())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "만든 사람은 내보낼 수 없다.");
        }
        participant.remove(Instant.now());
        pushSubscriptions.deleteAllOf(participantId);
        realtime.participantRemoved(tripId, participantId);
    }

    /**
     * 참여자가 스스로 여행에서 나간다(결정 0085). 만든 사람의 내보내기와 같은 상태가 된다.
     * 만든 사람은 나갈 수 없다. 여행 지우기가 있다. 그 사람이 켠 기기 알림은 지운다(결정 0092).
     * 이미 나간 토큰이면 아무것도 바꾸지 않고 같은 답을 준다. 알림도 다시 보내지 않는다.
     */
    @Transactional
    public void leave(ParticipantToken token, UUID tripId) {
        requireSameTrip(token, tripId);
        Trip trip = trips.findById(tripId).orElseThrow(TripService::tripNotFound);
        Participant owner = trip.getCreatedBy();
        if (owner != null && token.participantId().equals(owner.getId())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "만든 사람은 여행에서 나갈 수 없다. 여행을 지운다.");
        }
        Participant me = participants.findByIdAndTrip_Id(token.participantId(), tripId)
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "이 여행의 참여자가 아니다."));
        if (me.isRemoved()) {
            return;
        }
        me.remove(Instant.now());
        pushSubscriptions.deleteAllOf(me.getId());
        realtime.participantRemoved(tripId, me.getId());
    }

    /**
     * 여행을 보관한다(결정 0108). 목록에서 '보관한 여행'으로 접을 뿐 여행은 그대로 열리고 고칠 수 있다.
     * 이미 보관했으면 처음 보관한 시각을 그대로 둔다. 여행 수 상한에는 그대로 센다.
     */
    @Transactional
    public TripResponse archive(KakaoAccount me, UUID tripId) {
        Trip trip = ownedTrip(me, tripId);
        trip.archive(Instant.now());
        return TripResponse.of(trip);
    }

    /** 보관을 되돌린다(결정 0108). 보관하지 않은 여행이어도 같은 답이다. */
    @Transactional
    public TripResponse unarchive(KakaoAccount me, UUID tripId) {
        Trip trip = ownedTrip(me, tripId);
        trip.unarchive();
        return TripResponse.of(trip);
    }

    /**
     * 여행을 지운다(결정 0036). 참여자, 초대, 여행 요약, Yjs 저장본, 웹 푸시 구독이 DB cascade로 함께 지워진다.
     * 실시간 서버는 알림을 받아 이 여행의 연결을 모두 닫는다.
     * 사진 파일은 지울 일만 적어 두고 나중에 지운다(결정 0042). 저장소가 꺼져 있어도 여행은 지워진다.
     */
    @Transactional
    public void delete(KakaoAccount me, UUID tripId) {
        ownedTrip(me, tripId);
        realtime.tripDeleted(tripId);
        photoCleanup.schedule(tripId);
        trips.deleteTrip(tripId);
    }

    /**
     * 내가 만든 여행을 모두 지운다(결정 0089, 탈퇴). 여행마다 {@link #delete}와 같은 일을 한다.
     * 여행 만들기와 같은 잠금을 잡는다. 지우는 사이에 같은 사람이 만든 여행이 지우기를 비껴가지 않는다.
     *
     * @return 지운 여행 수
     */
    @Transactional
    public int deleteAllOwned(KakaoAccount me) {
        lockOwner(me);
        List<UUID> tripIds = trips.findAllCreatedBy(me.id()).stream().map(Trip::getId).toList();
        for (UUID tripId : tripIds) {
            realtime.tripDeleted(tripId);
            photoCleanup.schedule(tripId);
            trips.deleteTrip(tripId);
        }
        return tripIds.size();
    }

    @Transactional(readOnly = true)
    public TripResponse get(ParticipantToken token, UUID tripId) {
        requireSameTrip(token, tripId);
        return trips.findById(tripId).map(TripResponse::of).orElseThrow(TripService::tripNotFound);
    }

    /**
     * 제목, 기간, 지역, 나라, 시간대를 바꾼다. 편집 권한이면 누구나 한다(결정 0033, 0088, 0095).
     * 핀과 동선은 Day 번호로 붙어 있다. 기간이 줄어 밖으로 나간 Day의 동선과 밤의 숙소는 지우지 않고 숨긴다.
     */
    @Transactional
    public TripResponse update(ParticipantToken token, UUID tripId, TripRequest request) {
        requireSameTrip(token, tripId);
        if (token.role() != InviteRole.EDIT) {
            throw new ApiException(ErrorCode.FORBIDDEN, "보기 권한으로는 여행 정보를 고칠 수 없다.");
        }
        Trip trip = trips.findById(tripId).orElseThrow(TripService::tripNotFound);
        trip.update(request.title(), request.startDate(), request.endDate(), request.region(), request.country(),
                request.timeZone());
        return TripResponse.of(trip);
    }

    @Transactional(readOnly = true)
    public List<ParticipantResponse> participants(ParticipantToken token, UUID tripId) {
        requireSameTrip(token, tripId);
        Trip trip = trips.findById(tripId).orElseThrow(TripService::tripNotFound);
        return ParticipantResponse.listOf(participants.findByTrip_IdOrderByIdAsc(tripId), trip.getCreatedBy());
    }

    /**
     * 한 사람이 가진 여행 수의 상한을 지킨다(결정 0053). 같은 사람의 만들기를 커밋까지 한 줄로 세운 뒤 센다.
     * 사람 테이블이 없어 잠글 행이 없다. 그래서 카카오 회원번호로 만든 advisory lock을 쓴다. 다른 사람은 기다리지 않는다.
     */
    private void requireRoomForTrip(KakaoAccount me) {
        lockOwner(me);
        if (trips.countCreatedBy(me.id()) >= maxPerOwner) {
            throw new ApiException(ErrorCode.TRIP_LIMIT_EXCEEDED,
                    "한 사람이 여행을 " + maxPerOwner + "개까지 가질 수 있다.");
        }
    }

    /** 같은 사람의 여행 만들기와 탈퇴를 커밋까지 한 줄로 세운다. 트랜잭션 안에서 부른다. */
    private void lockOwner(KakaoAccount me) {
        jdbc.sql("select pg_advisory_xact_lock(hashtextextended('trip-owner:' || ?, 0))")
                .param(Long.toString(me.id())).query((row, number) -> true).single();
    }

    /** 내가 만든 여행. 없으면 404, 남의 여행이면 403이다. 트랜잭션 안에서 부른다(만든 사람을 늦게 읽는다). */
    public Trip ownedTrip(KakaoAccount me, UUID tripId) {
        Trip trip = trips.findById(tripId).orElseThrow(TripService::tripNotFound);
        Participant owner = trip.getCreatedBy();
        if (owner == null || !Objects.equals(owner.getKakaoAccountId(), me.id())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "내가 만든 여행이 아니다.");
        }
        return trip;
    }

    private static void requireSameTrip(ParticipantToken token, UUID tripId) {
        if (!token.tripId().equals(tripId)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "토큰의 여행이 아니다.");
        }
    }

    private InviteCodesResponse currentCodes(UUID tripId, Instant now) {
        List<Invite> newestFirst = invites.findByTrip_IdOrderByIdDesc(tripId);
        return new InviteCodesResponse(latestOpenCode(newestFirst, InviteRole.EDIT, now),
                latestOpenCode(newestFirst, InviteRole.VIEW, now));
    }

    private void expireOpenInvites(UUID tripId, InviteRole role, Instant now) {
        invites.findByTrip_IdOrderByIdDesc(tripId).stream()
                .filter(invite -> invite.getRole() == role && !invite.isExpiredAt(now))
                .forEach(invite -> invite.setExpiresAt(now));
    }

    private static String latestOpenCode(List<Invite> newestFirst, InviteRole role, Instant now) {
        return newestFirst.stream()
                .filter(invite -> invite.getRole() == role && !invite.isExpiredAt(now))
                .map(Invite::getToken)
                .findFirst()
                .orElse(null);
    }

    private static ApiException tripNotFound() {
        return new ApiException(ErrorCode.NOT_FOUND, "여행이 없다.");
    }
}
