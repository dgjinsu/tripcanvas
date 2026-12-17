package com.tripcanvas.api.photo;

import com.tripcanvas.api.photo.PhotoStorage.StoredFile;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;

/** 테스트가 저장소의 작은 파일을 바이트 배열로 다룬다. */
final class PhotoFiles {

    private PhotoFiles() {
    }

    static void put(PhotoStorage storage, String key, byte[] bytes) {
        try {
            Path file = Files.createTempFile("photo-test-", ".tmp");
            try {
                storage.put(key, Files.write(file, bytes), "image/jpeg");
            } finally {
                Files.delete(file);
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** 없으면 {@code null}이다. */
    static byte[] read(PhotoStorage storage, String key) {
        try (StoredFile file = storage.open(key)) {
            return file == null ? null : file.content().readAllBytes();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
