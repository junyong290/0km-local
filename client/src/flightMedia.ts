export type FlightPhase = "DEPARTURE" | "CRUISE" | "LANDING";
export interface MediaAsset {
  id: string;
  path: string | null;
  posterPath?: string;
  role: string;
  label?: string;
  status: string;
  durationMs: number;
  usageRightsConfirmed: boolean;
  deliveryAssetId?: string;
  webPath?: string;
}
interface MediaScene {
  status: string;
  views?: MediaAsset[];
  durationMs?: number;
}
interface MediaLibrary {
  assets: MediaAsset[];
  scenes: Record<string, MediaScene>;
}
let loading: Promise<MediaLibrary> | undefined;
export function readFlightMedia() {
  return (loading ??= fetch("/media/manifest.json")
    .then((r) => {
      if (!r.ok) throw Error("영상 정보를 읽을 수 없습니다.");
      return r.json() as Promise<MediaLibrary>;
    })
    .catch((e) => {
      loading = undefined;
      throw e;
    }));
}
export function visibleAsset(asset: MediaAsset, scene?: MediaScene) {
  if (!asset.path || !scene) return false;
  if (
    scene.status === "READY" &&
    asset.status === "READY" &&
    asset.usageRightsConfirmed
  )
    return true;
  return (
    import.meta.env.DEV &&
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) &&
    ["LOCAL_PREVIEW", "READY"].includes(scene.status) &&
    ["LOCAL_PREVIEW", "READY"].includes(asset.status)
  );
}
export async function flightClips() {
  const m = await readFlightMedia();
  function approved(list: MediaAsset[], scene: MediaScene) {
    return list
      .filter((a) => visibleAsset(a, scene))
      .map((a) => {
        const web = m.assets.find(
          (item) => item.id === a.deliveryAssetId && visibleAsset(item, scene),
        );
        return { ...a, webPath: web?.path ?? undefined };
      });
  }
  return {
    DEPARTURE: approved(
      m.assets.filter((a) => a.role === "DEPARTURE"),
      m.scenes.departure,
    ),
    CRUISE: approved(m.scenes.cruise.views ?? [], m.scenes.cruise),
    LANDING: approved(
      m.assets.filter((a) => a.role === "LANDING"),
      m.scenes.landing,
    ),
  };
}
