package com.tripcanvas.api.push;

import com.tripcanvas.api.auth.ParticipantToken;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.push.CommentPushText.Kind;
import com.tripcanvas.api.push.PushDtos.CommentNotificationRequest;
import com.tripcanvas.api.push.PushDtos.SubscriptionKeys;
import com.tripcanvas.api.push.PushDtos.SubscriptionRequest;
import com.tripcanvas.api.push.PushSender.Delivery;
import com.tripcanvas.api.push.PushSubscriptions.Subscription;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * 댓글 알림(결정 0092). 기기의 구독을 적고 지우며, 화면이 부탁한 알림을 받을 사람을 골라 {@link PushSender}에 넘긴다.
 *
 * <ul>
 *   <li>받는 사람은 그 여행에 지금 있는 참여자뿐이다. 보낸 사람 자신은 뺀다.
 *   <li>보낸 사람 이름, 부른 사람 이름, 여행 제목은 DB에서 채운다. 화면이 보낸 이름을 쓰지 않는다.
 *   <li>장소 이름과 댓글 글은 저장하지도, 로그에 남기지도 않는다.
 * </ul>
 */
@Service
class PushService {

    static final String UNNAMED_PLACE = "이름 없는 장소";
    static final int MAX_PLACE = 100;
    static final int MAX_TEXT = 1000;
    static final int MAX_MENTIONS = 10;
    static final int MAX_FOLLOWERS = 30;

    /** 알림 내용(JSON)의 상한. 암호화한 본문이 푸시 서비스의 4096바이트 안에 넉넉히 든다. 넘으면 글을 더 짧게 자른다. */
    static final int MAX_PAYLOAD = 3000;

    /** {@code Topic} 머리글의 길이. RFC 8030은 base64url 32자까지 받는다. */
    static final int TOPIC_LENGTH = 32;

    private static final Pattern ID = Pattern.compile("[0-9A-Za-z_-]{1,64}");
    private static final Pattern UUID_SHAPE =
            Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    private final PushSubscriptions subscriptions;
    private final PushSender sender;
    private final JdbcClient jdbc;
    private final JsonMapper json;
    private final int maxDevices;

    PushService(PushSubscriptions subscriptions, PushSender sender, JdbcClient jdbc, JsonMapper json,
            PushProperties properties) {
        this.subscriptions = subscriptions;
        this.sender = sender;
        this.jdbc = jdbc;
        this.json = json;
        this.maxDevices = properties.maxDevicesPerParticipant();
    }

    /** VAPID 공개 키. 푸시가 꺼져 있으면 {@code null}이다. */
    String publicKey() {
        return sender.publicKey();
    }

    /**
     * 이 기기의 구독을 적거나 지운다. 편집과 보기 권한 모두 한다.
     *
     * <ul>
     *   <li>둘 다 끄면 이 여행에서 이 기기의 줄을 지운다. 푸시가 꺼져 있어도 된다.
     *   <li>켜면 같은 여행에 같은 기기의 줄이 있어도 이 참여자의 것으로 덮는다. 그 참여자의 기기는 최근 {@code max}대만 남긴다.
     *   <li>푸시가 꺼져 있으면 켜지 못한다. 503 {@code PUSH_UNAVAILABLE}이다.
     * </ul>
     */
    @Transactional
    public void subscribe(ParticipantToken token, UUID tripId, SubscriptionRequest request) {
        requireSameTrip(token, tripId);
        if (request == null) {
            throw invalid("본문이 없다.");
        }
        if (request.mentions() == null || request.comments() == null) {
            throw invalid("mentions, comments: 켜는지 true나 false로 보낸다.");
        }
        String endpoint = request.endpoint();
        if (!request.mentions() && !request.comments()) {
            // 끄기는 주소의 꼴만 본다. 정한 푸시 서비스가 바뀌었어도 이 기기의 줄을 지울 수 있다.
            if (!PushEndpoints.isWellFormed(endpoint)) {
                throw invalid("endpoint: 푸시 주소가 없거나, 1000자를 넘거나, 쓸 수 없는 글자가 있다.");
            }
            subscriptions.delete(tripId, endpoint);
            return;
        }
        if (sender.endpoints().parse(endpoint) == null) {
            throw invalid("endpoint: 알려진 푸시 서비스의 https 주소가 아니다.");
        }
        SubscriptionKeys keys = request.keys();
        if (keys == null || !isDevicePublicKey(keys.p256dh())) {
            throw invalid("keys.p256dh: P-256 공개 키(65바이트)의 base64url이 아니다.");
        }
        if (!isAuthSecret(keys.auth())) {
            throw invalid("keys.auth: 16바이트의 base64url이 아니다.");
        }
        if (!sender.enabled()) {
            throw new ApiException(ErrorCode.PUSH_UNAVAILABLE, "지금은 알림을 보낼 수 없다. 서버에 VAPID 키가 없다.");
        }
        if (subscriptions.save(tripId, token.participantId(), endpoint, keys.p256dh(), keys.auth(),
                request.mentions(), request.comments())) {
            subscriptions.keepNewest(token.participantId(), maxDevices);
        }
    }

    /**
     * 댓글 알림을 부탁받는다. 받을 사람과 기기를 고르는 데까지 하고, 보내기는 {@link PushSender}가 뒤에서 한다.
     * 푸시가 꺼져 있으면 입력만 보고 아무것도 하지 않는다.
     */
    @Transactional(readOnly = true)
    public void notifyComment(ParticipantToken token, UUID tripId, CommentNotificationRequest request) {
        requireSameTrip(token, tripId);
        if (token.role() != InviteRole.EDIT) {
            throw new ApiException(ErrorCode.FORBIDDEN, "보기 권한으로는 댓글 알림을 부탁할 수 없다.");
        }
        Notice notice = check(request);
        if (!sender.enabled()) {
            return;
        }
        String tripTitle = jdbc.sql("select title from trip where id = ?").param(tripId)
                .query(String.class).optional().orElse(null);
        if (tripTitle == null) {
            return;
        }
        Map<String, String> names = new HashMap<>();
        Set<UUID> present = new HashSet<>();
        jdbc.sql("select id, nickname, removed_at is null as present from participant where trip_id = ?")
                .param(tripId)
                .query(row -> {
                    UUID id = row.getObject("id", UUID.class);
                    names.put(id.toString(), row.getString("nickname"));
                    if (row.getBoolean("present")) {
                        present.add(id);
                    }
                });
        UUID me = token.participantId();
        Set<UUID> mentioned = recipients(notice.mentions(), present, me);
        Set<UUID> followers = recipients(notice.followers(), present, me);
        Set<UUID> everyone = new LinkedHashSet<>(mentioned);
        everyone.addAll(followers);
        if (everyone.isEmpty()) {
            return;
        }
        List<Subscription> devices = subscriptions.of(tripId, everyone);
        if (devices.isEmpty()) {
            return;
        }
        String senderName = names.getOrDefault(me.toString(), CommentPushText.UNKNOWN_PERSON);
        Message message = new Message(tripId, notice, tripTitle, senderName, names, Instant.now().toEpochMilli());
        String topic = topic(tripId, notice.pinId());
        byte[] mentionPayload = null;
        byte[] commentPayload = null;
        List<Delivery> deliveries = new ArrayList<>();
        for (Subscription device : devices) {
            if (mentioned.contains(device.participantId()) && device.mentions()) {
                if (mentionPayload == null) {
                    mentionPayload = payload(Kind.MENTION, message);
                }
                deliveries.add(new Delivery(device, mentionPayload, null));
            } else if (followers.contains(device.participantId()) && device.comments()) {
                if (commentPayload == null) {
                    commentPayload = payload(Kind.COMMENT, message);
                }
                deliveries.add(new Delivery(device, commentPayload, topic));
            }
        }
        sender.sendLater(deliveries);
    }

    /** 확인을 마친 부탁. */
    private record Notice(String pinId, String commentId, String place, String text, List<UUID> mentions,
            List<UUID> followers) {
    }

    private record Message(UUID tripId, Notice notice, String tripTitle, String sender, Map<String, String> names,
            long at) {
    }

    /** 기기가 받는 알림 내용. 서비스 워커가 읽는다. {@code v}는 모양의 판이다. */
    record Payload(int v, String kind, String tripId, String pinId, String commentId, String trip, String sender,
            String place, String title, String body, long at) {
    }

    private byte[] payload(Kind kind, Message message) {
        Notice notice = message.notice();
        String title = CommentPushText.title(kind, message.sender(), notice.place());
        // 글을 자르는 길이를 줄여 가며 상한 안에 넣는다. 입력의 상한으로는 처음 길이에서 늘 들어간다.
        for (int limit = CommentPushText.MAX_BODY; ; limit /= 2) {
            byte[] bytes = json.writeValueAsBytes(new Payload(1, kind.value(), message.tripId().toString(),
                    notice.pinId(), notice.commentId(), message.tripTitle(), message.sender(), notice.place(), title,
                    CommentPushText.body(notice.text(), message.names(), limit), message.at()));
            if (bytes.length <= MAX_PAYLOAD || limit == 0) {
                return bytes;
            }
        }
    }

    /** 새 댓글의 {@code Topic}. 장소마다 같은 값이다. 여행 id와 핀 id를 그대로 드러내지 않는다. */
    static String topic(UUID tripId, String pinId) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest((tripId + ":" + pinId).getBytes(StandardCharsets.UTF_8));
            return P256.encodeBase64Url(digest).substring(0, TOPIC_LENGTH);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Set<UUID> recipients(List<UUID> asked, Set<UUID> present, UUID sender) {
        Set<UUID> out = new LinkedHashSet<>();
        for (UUID id : asked) {
            if (present.contains(id) && !id.equals(sender)) {
                out.add(id);
            }
        }
        return out;
    }

    private static Notice check(CommentNotificationRequest request) {
        if (request == null) {
            throw invalid("본문이 없다.");
        }
        if (request.pinId() == null || !ID.matcher(request.pinId()).matches()) {
            throw invalid("pinId: 영문, 숫자, _, - 로 1~64자다.");
        }
        if (request.commentId() == null || !ID.matcher(request.commentId()).matches()) {
            throw invalid("commentId: 영문, 숫자, _, - 로 1~64자다.");
        }
        String place = request.place() == null ? "" : request.place().strip();
        if (place.length() > MAX_PLACE) {
            throw invalid("place: 100자까지다.");
        }
        if (place.isEmpty()) {
            place = UNNAMED_PLACE;
        }
        String text = request.text() == null ? "" : request.text().strip();
        if (text.isEmpty() || text.length() > MAX_TEXT) {
            throw invalid("text: 댓글 글은 1~1000자다.");
        }
        return new Notice(request.pinId(), request.commentId(), place, text,
                participantIds("mentions", request.mentions(), MAX_MENTIONS),
                participantIds("followers", request.followers(), MAX_FOLLOWERS));
    }

    /**
     * 받을 사람 id. 참여자 id 꼴(UUID)이 아닌 값은 버린다. 화면은 문서에서 이 목록을 읽는데, 문서에 틀린 값이
     * 하나 있다고 그 장소의 알림이 모두 막히면 안 된다. 수 상한은 버리기 전의 수로 본다.
     */
    private static List<UUID> participantIds(String field, List<String> values, int max) {
        if (values == null) {
            return List.of();
        }
        if (values.size() > max) {
            throw invalid(field + ": " + max + "명까지다.");
        }
        List<UUID> ids = new ArrayList<>(values.size());
        for (String value : values) {
            if (value != null && UUID_SHAPE.matcher(value).matches()) {
                ids.add(UUID.fromString(value));
            }
        }
        return ids;
    }

    private static boolean isDevicePublicKey(String value) {
        try {
            P256.publicKey(P256.decodeBase64Url(value));
            return value.length() <= 100;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static boolean isAuthSecret(String value) {
        try {
            return P256.decodeBase64Url(value).length == WebPushEncryption.AUTH_LENGTH && value.length() <= 50;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static void requireSameTrip(ParticipantToken token, UUID tripId) {
        if (!token.tripId().equals(tripId)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "이 여행의 참여자 토큰이 아니다.");
        }
    }

    private static ApiException invalid(String detail) {
        return new ApiException(ErrorCode.VALIDATION, detail);
    }
}
