import { describe, expect, it } from "vitest";
import {
  createDemoServices,
  createMemoryStorage,
  demoNearestStation,
  demoPlaceSearch,
} from "./demoServices";

const names = async (query: string) =>
  (await demoPlaceSearch.searchPlaces(query, 1)).places.map(({ name }) => name);

describe("견본의 장소 검색", () => {
  it("이름의 일부로 찾는다. 띄어쓰기는 달라도 된다", async () => {
    expect(await names("태종")).toEqual(["태종대"]);
    expect(await names("오륙도스카이워크")).toEqual(["오륙도 스카이워크"]);
  });

  it("낱말이 이름과 주소에 모두 있어야 찾는다", async () => {
    expect(await names("해운대 미술관")).toEqual(["부산시립미술관"]);
    expect(await names("해운대 태종대")).toEqual([]);
  });

  it("없는 곳과 빈칸은 빈 결과다", async () => {
    expect(await names("경복궁")).toEqual([]);
    expect(await names("  ")).toEqual([]);
  });

  it("안내 글에 적은 장소는 정말 나온다", async () => {
    const { searchSource } = createDemoServices();
    for (const name of ["태종대", "해동용궁사"]) {
      expect(searchSource).toContain(name);
      expect(await names(name)).toEqual([name]);
    }
  });
});

describe("견본의 가까운 역", () => {
  it("가장 가까운 역과 걷는 시간을 어림한다", () => {
    const near = demoNearestStation({ lat: 35.1612, lng: 129.1637 });
    expect(near.name).toBe("해운대역 2호선");
    expect(near.distance).toBeGreaterThan(400);
    expect(near.distance).toBeLessThan(650);
    expect(near.walkMinutes).toBe(Math.ceil(((near.distance ?? 0) * 1.3) / 67));
  });

  it("5km 안에 없으면 없다고 답한다", () => {
    expect(demoNearestStation({ lat: 37.5, lng: 127 })).toEqual({
      name: null,
      distance: null,
      walkMinutes: null,
    });
  });
});

describe("견본의 저장소", () => {
  it("localStorage처럼 쓰고 지운다", () => {
    const storage = createMemoryStorage();
    storage.setItem("a", "1");
    storage.setItem("b", "2");
    expect(storage.length).toBe(2);
    expect(storage.key(1)).toBe("b");
    expect(storage.key(2)).toBeNull();
    storage.removeItem("a");
    expect(storage.getItem("a")).toBeNull();
    expect(storage.getItem("b")).toBe("2");
  });

  it("열 때마다 빈 저장소다", () => {
    createDemoServices().openStorage().setItem("a", "1");
    expect(createDemoServices().openStorage().length).toBe(0);
  });
});
