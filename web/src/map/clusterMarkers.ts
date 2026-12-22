// 묶음(pinClusters.ts)을 지도 어댑터의 addMarker로 그린다. 누르면 onOpen으로 알리기만 한다.
// 이 층은 문서도 접속 상태도 쓰지 않는다. 지도를 옮기는 것은 부르는 쪽이 useFollow의 move로 한다.
import type { MapView, MarkerHandle } from "./mapView";
import { sameCluster, type PinCluster } from "./pinClusters";

export interface ClusterLayer {
  update(clusters: readonly PinCluster[]): void;
  destroy(): void;
}

interface Entry {
  cluster: PinCluster;
  element: HTMLButtonElement;
  marker: MarkerHandle;
}

/**
 * 낭독기가 읽는 이름. 보이는 숫자를 그대로 담는다.
 * 숫자와 `곳`을 띄어 써서 보이는 숫자가 이름의 한 낱말이 되게 한다. 음성으로 숫자를 말해 누를 수 있다(결정 0111).
 */
export function clusterLabel(count: number): string {
  return `가까운 장소 ${count} 곳, 눌러서 크게 보기`;
}

function renderCluster(element: HTMLButtonElement, cluster: PinCluster) {
  element.className = "map-cluster";
  element.dataset.clusterId = cluster.id;
  element.setAttribute("aria-label", clusterLabel(cluster.ids.length));
  element.textContent = String(cluster.ids.length);
}

export function createClusterLayer(
  map: MapView,
  onOpen: () => ((cluster: PinCluster) => void) | undefined,
): ClusterLayer {
  const entries = new Map<string, Entry>();

  const remove = (entry: Entry) => {
    entry.marker.remove();
    entries.delete(entry.cluster.id);
  };

  return {
    update(clusters) {
      const ids = new Set(clusters.map((cluster) => cluster.id));
      for (const entry of [...entries.values()]) {
        if (!ids.has(entry.cluster.id)) {
          remove(entry);
        }
      }
      for (const cluster of clusters) {
        const entry = entries.get(cluster.id);
        if (!entry) {
          const element = document.createElement("button");
          element.type = "button";
          renderCluster(element, cluster);
          const created: Entry = {
            cluster,
            element,
            marker: map.addMarker(element, cluster.position),
          };
          // 누를 때의 묶음을 넘긴다. 그사이 핀이 바뀌었으면 바뀐 묶음이다.
          element.addEventListener("click", () => onOpen()?.(created.cluster));
          entries.set(cluster.id, created);
          continue;
        }
        if (sameCluster(entry.cluster, cluster)) {
          continue;
        }
        if (entry.cluster.ids.length !== cluster.ids.length) {
          renderCluster(entry.element, cluster);
        }
        if (
          entry.cluster.position.lat !== cluster.position.lat ||
          entry.cluster.position.lng !== cluster.position.lng
        ) {
          entry.marker.setPosition(cluster.position);
        }
        entry.cluster = cluster;
      }
    },

    destroy() {
      for (const entry of [...entries.values()]) {
        remove(entry);
      }
    },
  };
}
