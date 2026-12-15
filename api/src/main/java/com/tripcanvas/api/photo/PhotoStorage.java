package com.tripcanvas.api.photo;

/** 사진 파일을 두는 곳. 운영과 개발은 S3 호환 저장소이고, 이 인터페이스 밖으로 S3 모양을 내보내지 않는다. */
interface PhotoStorage {

    /** 파일을 넣는다. 실패하면 {@link StorageException}이다. */
    void put(String key, byte[] bytes, String contentType);

    /** 파일을 꺼낸다. 없으면 {@code null}이다. 실패하면 {@link StorageException}이다. */
    byte[] get(String key);

    /** 파일을 지운다. 없어도 실패가 아니다. 실패하면 {@link StorageException}이다. */
    void delete(String key);

    /** 저장소가 실패했다. 응답 본문이나 키를 메시지에 담지 않는다. */
    class StorageException extends RuntimeException {

        StorageException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    /** 저장소 값이 비어 있을 때. 사진 말고 다른 기능은 그대로 쓸 수 있게 서버는 뜬다. */
    static PhotoStorage unconfigured() {
        return new PhotoStorage() {
            @Override
            public void put(String key, byte[] bytes, String contentType) {
                throw notConfigured();
            }

            @Override
            public byte[] get(String key) {
                throw notConfigured();
            }

            @Override
            public void delete(String key) {
                throw notConfigured();
            }

            private StorageException notConfigured() {
                return new StorageException("파일 저장소가 설정되지 않았다(S3_*).", null);
            }
        };
    }
}
