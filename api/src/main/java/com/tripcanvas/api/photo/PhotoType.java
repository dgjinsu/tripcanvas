package com.tripcanvas.api.photo;

import java.util.Arrays;

/**
 * 받는 사진 형식. 요청의 {@code Content-Type}을 믿지 않고 파일 앞 바이트로 판단한다.
 *
 * <p>사진은 화면과 같은 출처에서 내준다. HTML 같은 파일을 사진으로 받아 두면 남의 브라우저에서 스크립트가 돌 수 있다.
 */
enum PhotoType {
    JPEG("image/jpeg", "jpg"),
    PNG("image/png", "png"),
    WEBP("image/webp", "webp");

    /** {@link #detect}가 보는 앞머리 길이. 파일에서 이만큼만 읽으면 된다. */
    static final int HEADER_BYTES = 12;

    private static final byte[] PNG_SIGNATURE = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};

    final String contentType;
    final String extension;

    PhotoType(String contentType, String extension) {
        this.contentType = contentType;
        this.extension = extension;
    }

    /** 알아보지 못하면 {@code null}이다. */
    static PhotoType detect(byte[] bytes) {
        if (bytes.length >= 3 && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF) {
            return JPEG;
        }
        if (bytes.length >= PNG_SIGNATURE.length
                && Arrays.equals(bytes, 0, PNG_SIGNATURE.length, PNG_SIGNATURE, 0, PNG_SIGNATURE.length)) {
            return PNG;
        }
        if (bytes.length >= 12 && ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) {
            return WEBP;
        }
        return null;
    }

    static PhotoType fromContentType(String contentType) {
        for (PhotoType type : values()) {
            if (type.contentType.equals(contentType)) {
                return type;
            }
        }
        return null;
    }

    private static boolean ascii(byte[] bytes, int offset, String text) {
        for (int i = 0; i < text.length(); i++) {
            if (bytes[offset + i] != text.charAt(i)) {
                return false;
            }
        }
        return true;
    }
}
