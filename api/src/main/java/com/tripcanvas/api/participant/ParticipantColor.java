package com.tripcanvas.api.participant;

import java.util.List;
import java.util.Locale;
import java.util.Optional;

/** 참여자 색 6개(docs/mockups/design-rules.md). 한 여행에서 겹치지 않는다. */
public final class ParticipantColor {

    /** 만든 사람의 색. */
    public static final String OWNER = "#2563EB";

    public static final List<String> ALL = List.of(
            OWNER, "#DB2777", "#047857", "#B45309", "#7048E8", "#0E7490");

    private ParticipantColor() {
    }

    /** 6개 중 하나면 대문자 {@code #RRGGBB}로 돌려준다. 아니면 비어 있다. */
    public static Optional<String> normalize(String color) {
        if (color == null) {
            return Optional.empty();
        }
        String upper = color.strip().toUpperCase(Locale.ROOT);
        return ALL.contains(upper) ? Optional.of(upper) : Optional.empty();
    }
}
