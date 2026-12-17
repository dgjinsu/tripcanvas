package com.tripcanvas.api.photo;

import java.nio.file.Path;
import java.util.UUID;

/** 실제 저장소에 넘긴다. 테스트가 일부만 바꿔 실패와 겹침을 흉내 낸다. */
class WrappedStorage implements PhotoStorage {

    private final PhotoStorage real;

    WrappedStorage(PhotoStorage real) {
        this.real = real;
    }

    @Override
    public void put(String key, Path file, String contentType) {
        real.put(key, file, contentType);
    }

    @Override
    public StoredFile open(String key) {
        return real.open(key);
    }

    @Override
    public void delete(String key) {
        real.delete(key);
    }

    @Override
    public int deleteTrip(UUID tripId) {
        return real.deleteTrip(tripId);
    }
}
