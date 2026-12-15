package com.tripcanvas.api.invite;

import java.util.Arrays;
import java.util.Optional;

/** 초대 링크의 권한. 편집용과 보기용 두 가지다(F-02). */
public enum InviteRole {
    EDIT,
    VIEW;

    /** {@code EDIT}이나 {@code VIEW}면 그 권한이다. 대소문자를 가린다. 아니면 비어 있다. */
    public static Optional<InviteRole> parse(String value) {
        return Arrays.stream(values()).filter(role -> role.name().equals(value)).findFirst();
    }
}
