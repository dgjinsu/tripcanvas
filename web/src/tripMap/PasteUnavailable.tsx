import { CloseButton } from "../components/ui";

/** 붙여넣기를 쓸 수 없는 견본 여행에서 붙여넣기 자리에 두는 안내(결정 0068) */
export function PasteUnavailable({ onClose }: { onClose: () => void }) {
  return (
    <section className="card paste-panel" aria-labelledby="paste-unavailable">
      <div className="row spread head-row panel-head">
        <h2 id="paste-unavailable" className="paste-title">
          붙여넣기는 견본에서 쓸 수 없어요
        </h2>
        <CloseButton onClick={onClose} />
      </div>
      <p>
        내 여행에서는 지도, 숙소, 블로그 링크나 장소 이름을 붙여 넣어 후보를
        모아요.
      </p>
      <p className="sub">
        견본에서는 장소를 검색하거나, 지도를 우클릭하거나 길게 눌러 후보를 넣어
        보세요.
      </p>
    </section>
  );
}
