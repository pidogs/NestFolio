import type {
  FloorBounds,
  FloorInfo,
  NormalizedImxData,
  PanoDestination,
  PanoItem,
  PhotoItem,
  PhotoLocation,
  Point2D,
} from "./types";

export interface RawImageSource {
  url?: string;
  width?: number;
}

export interface RawMixedSources {
  webp?: RawImageSource[];
  jpeg?: RawImageSource[];
}

export interface RawMlsPhoto {
  photoKey?: string;
  mixedSources?: RawMixedSources;
  caption?: string;
}

export interface RawPropPhoto {
  mixedSources?: RawMixedSources;
}

export interface RawProperty {
  address?: {
    streetAddress?: string;
  };
  isUndisclosedAddress?: boolean;
  price?: number | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  livingAreaValue?: number | null;
  attributionInfo?: {
    agentName?: string;
    brokerName?: string;
  };
  postingContact?: {
    name?: string;
  };
  mlsPhotos?: RawMlsPhoto[];
  photos?: RawPropPhoto[];
}

export interface RawCarouselSource {
  id?: string;
  url?: string;
}

export interface RawCarouselPhoto {
  highRes?: RawCarouselSource;
  mls?: RawCarouselSource;
}

export interface RawRoom {
  id?: string;
  floorId?: string;
  panoIds?: string[];
  photoIds?: string[];
}

export interface RawPhotoLocation {
  photoId?: string;
  floorId?: string;
  position?: Partial<Point2D>;
  viewAngle?: number;
  horizontalFov?: number;
}

export interface RawVisualizationLayer {
  src?: string;
  fallbackSrc?: string;
  withoutFixturesSource?: string;
  bounds?: Partial<FloorBounds>;
}

export interface RawVisualization {
  floorId?: string;
  svg?: RawVisualizationLayer;
  png?: RawVisualizationLayer;
}

export interface RawFloor {
  id?: string;
  name?: string;
  sqft?: number | null;
  entrancePanoId?: string | null;
}

export interface RawPanoDestination {
  destEntityId?: string;
  title?: string;
  departureAngle?: number;
  panoRelativeAngle?: number;
}

export interface RawPanoTextureUrls {
  pano8k?: string;
  pano4k?: string;
  pano512?: string;
  thumbnail?: string;
}

export interface RawPano {
  entityId?: string;
  floorId?: string;
  title?: string;
  startAngle?: number;
  fov?: number;
  textureFileUrls?: RawPanoTextureUrls;
  destinations?: RawPanoDestination[];
}

export interface RawPanoWorldLoc {
  panoId?: string;
  center?: Partial<Point2D>;
  horizontalAngle?: number;
  order?: number;
}

export interface RawRichMedia {
  panos?: RawPano[];
  rooms?: RawRoom[];
  photoLoc?: {
    pixel?: RawPhotoLocation[];
  };
  carouselPhotos?: RawCarouselPhoto[];
  visualizations?: RawVisualization[];
  floors?: RawFloor[];
  panoLoc?: {
    world?: RawPanoWorldLoc[];
  };
  defaultStartingFloor?: string;
}

export interface RawImxPayload {
  property?: RawProperty;
  richMedia?: RawRichMedia;
  agentPhotoUrl?: string;
}

interface RoomPhotoMeta {
  floorId: string | undefined;
  roomTitle: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRawImxPayload(value: unknown): value is RawImxPayload {
  return isRecord(value) && isRecord(value.richMedia);
}

function isPoint2D(pt: Partial<Point2D> | null | undefined): pt is Point2D {
  return pt != null && typeof pt.x === "number" && typeof pt.y === "number";
}

function isValidBounds(b: Partial<FloorBounds> | null | undefined): b is FloorBounds {
  return (
    b != null &&
    typeof b.xMin === "number" &&
    typeof b.xMax === "number" &&
    typeof b.yMin === "number" &&
    typeof b.yMax === "number"
  );
}

function toPhotoLocation(loc: RawPhotoLocation | null | undefined): PhotoLocation | null {
  if (
    !loc ||
    typeof loc.photoId !== "string" ||
    !loc.photoId ||
    typeof loc.floorId !== "string" ||
    !isPoint2D(loc.position) ||
    typeof loc.viewAngle !== "number"
  ) {
    return null;
  }
  const result: PhotoLocation = {
    photoId: loc.photoId,
    floorId: loc.floorId,
    position: { x: loc.position.x, y: loc.position.y },
    viewAngle: loc.viewAngle,
  };
  if (typeof loc.horizontalFov === "number") {
    result.horizontalFov = loc.horizontalFov;
  }
  return result;
}

function findImxEntryInObject(obj: unknown): RawImxPayload | null {
  if (!isRecord(obj)) return null;
  if (isRawImxPayload(obj)) return obj;
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (isRawImxPayload(val)) {
      return val;
    }
  }
  return null;
}

function extractAgentPhotoFromPageProps(pageProps: Record<string, unknown> | null): string | undefined {
  if (!pageProps) return undefined;
  const initialState = isRecord(pageProps.initialState) ? pageProps.initialState : null;
  const property = initialState && isRecord(initialState.property) ? initialState.property : null;
  const attribution = property && isRecord(property.attribution) ? property.attribution : null;
  if (!attribution) return undefined;

  const agents = isRecord(attribution.agents) ? attribution.agents : null;
  if (agents) {
    for (const val of Object.values(agents)) {
      if (!isRecord(val)) continue;
      if (typeof val.profilePhotoUrl === "string" && val.profilePhotoUrl) {
        return val.profilePhotoUrl;
      }
      if (typeof val.photoUrl === "string" && val.photoUrl) {
        return val.photoUrl;
      }
    }
  }

  const creator = isRecord(attribution.creator) ? attribution.creator : null;
  if (creator) {
    if (typeof creator.photoUrl === "string" && creator.photoUrl) {
      return creator.photoUrl;
    }
    if (typeof creator.profilePhotoUrl === "string" && creator.profilePhotoUrl) {
      return creator.profilePhotoUrl;
    }
  }

  return undefined;
}

/**
 * Extracts a raw Zillow IMX payload from saved HTML (`__NEXT_DATA__`),
 * full `__NEXT_DATA__` JSON, unwrapped `serializedCache`, or a direct
 * `{ property, richMedia }` object.
 */
export function extractImxPayload(rawText: string): RawImxPayload {
  let text = rawText.trim();

  // Support saved HTML pages containing <script id="__NEXT_DATA__">
  if (text.startsWith("<")) {
    const match = text.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
    if (match && match[1]) {
      text = match[1].trim();
    } else {
      throw new Error("HTML file detected, but no __NEXT_DATA__ JSON script tag was found.");
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error("Could not parse file as JSON: " + message);
  }

  // Case 1: Full Next.js __NEXT_DATA__ object (e.g. raw, Untitled-1.json)
  if (isRecord(parsed)) {
    const props = isRecord(parsed.props) ? parsed.props : null;
    const pageProps = props && isRecord(props.pageProps) ? props.pageProps : null;
    const apiClientConfig =
      pageProps && isRecord(pageProps.apiClientConfig) ? pageProps.apiClientConfig : null;
    const scRaw = apiClientConfig ? apiClientConfig.serializedCache : undefined;

    if (scRaw) {
      const sc: unknown = typeof scRaw === "string" ? (JSON.parse(scRaw) as unknown) : scRaw;
      const entry = findImxEntryInObject(sc);
      if (entry) {
        const agentPhotoUrl = extractAgentPhotoFromPageProps(pageProps);
        return agentPhotoUrl ? { ...entry, agentPhotoUrl } : entry;
      }
    }
  }

  // Case 2: Unwrapped serializedCache object (e.g. Untitled-2.json)
  const directEntry = findImxEntryInObject(parsed);
  if (directEntry) return directEntry;

  // Case 3: Direct { property, richMedia } payload
  if (isRawImxPayload(parsed)) {
    return parsed;
  }

  throw new Error(
    "Unsupported JSON structure. Expected a Zillow IMX file containing richMedia floor plan and photo data."
  );
}

function pickBestUrl(
  mixedSources: RawMixedSources | null | undefined,
  preferSmaller: boolean
): string | null {
  if (!mixedSources) return null;
  const webp = mixedSources.webp;
  const jpeg = mixedSources.jpeg;
  const list = (webp && webp.length ? webp : jpeg) ?? [];
  if (!list.length) return null;

  const sorted = [...list].sort((a, b) => (a.width || 0) - (b.width || 0));
  const picked = preferSmaller ? sorted[0] : sorted[sorted.length - 1];
  return picked?.url ?? null;
}

function getBoundsFromViz(viz: RawVisualization): FloorBounds | null {
  const svgBounds = viz.svg?.bounds;
  if (isValidBounds(svgBounds)) return svgBounds;
  const pngBounds = viz.png?.bounds;
  if (isValidBounds(pngBounds)) return pngBounds;
  return null;
}

function computeAspectFromBounds(viz: RawVisualization): number {
  const b = getBoundsFromViz(viz);
  if (b) {
    const dx = Math.abs(b.xMax - b.xMin);
    const dy = Math.abs(b.yMax - b.yMin);
    if (dx > 0 && dy > 0) return dx / dy;
  }
  return 4 / 3;
}

function extractFloorMedia(viz: RawVisualization): {
  primarySrc: string;
  fallbackSrc: string;
  aspect: number;
  bounds: FloorBounds | null;
} {
  const svgSrc =
    (viz.svg && (viz.svg.src || viz.svg.fallbackSrc || viz.svg.withoutFixturesSource)) || "";
  const pngSrc = (viz.png && viz.png.src) || "";
  const bounds = getBoundsFromViz(viz);
  return {
    primarySrc: svgSrc || pngSrc,
    fallbackSrc: pngSrc || svgSrc,
    aspect: computeAspectFromBounds(viz),
    bounds,
  };
}

/**
 * Normalizes a raw Zillow IMX payload into ordered photos, floors with bounds/aspect,
 * 3D panoramas with floor-plan coordinates and destinations, and property metadata.
 */
export function normalizeImxData(payload: RawImxPayload): NormalizedImxData {
  const prop: RawProperty = payload.property ?? {};
  const rm: RawRichMedia = payload.richMedia ?? {};

  // Map panoId -> title (used to infer room names)
  const panoTitleById = new Map<string, string>();
  if (Array.isArray(rm.panos)) {
    for (const pano of rm.panos) {
      if (pano && pano.entityId && pano.title) {
        panoTitleById.set(pano.entityId, pano.title);
      }
    }
  }

  // Map photoId -> room metadata
  const roomByPhotoId = new Map<string, RoomPhotoMeta>();
  if (Array.isArray(rm.rooms)) {
    for (const room of rm.rooms) {
      if (!room || !Array.isArray(room.photoIds)) continue;
      let roomTitle: string | null = null;
      if (Array.isArray(room.panoIds)) {
        for (const pid of room.panoIds) {
          const title = panoTitleById.get(pid);
          if (title !== undefined) {
            roomTitle = title;
            break;
          }
        }
      }
      for (const photoId of room.photoIds) {
        roomByPhotoId.set(photoId, {
          floorId: room.floorId,
          roomTitle,
        });
      }
    }
  }

  // Map photoId -> photoLoc.pixel entry
  const photoLocById = new Map<string, PhotoLocation>();
  const pixelLocs = rm.photoLoc && Array.isArray(rm.photoLoc.pixel) ? rm.photoLoc.pixel : [];
  for (const rawLoc of pixelLocs) {
    const loc = toPhotoLocation(rawLoc);
    if (loc) {
      photoLocById.set(loc.photoId, loc);
    }
  }

  // Map photoKey -> mlsPhoto details
  const mlsByKey = new Map<string, RawMlsPhoto>();
  if (Array.isArray(prop.mlsPhotos)) {
    for (const mp of prop.mlsPhotos) {
      if (mp && mp.photoKey) {
        mlsByKey.set(mp.photoKey, mp);
      }
    }
  }

  // Build ordered photo list
  const photos: PhotoItem[] = [];
  const carousel = Array.isArray(rm.carouselPhotos) ? rm.carouselPhotos : [];

  if (carousel.length > 0) {
    carousel.forEach((item, idx) => {
      const sourceObj: RawCarouselSource = (item && (item.highRes || item.mls)) || {};
      const photoId = sourceObj.id || `photo-${idx + 1}`;
      const mls = mlsByKey.get(photoId);
      const fallbackPropPhoto = Array.isArray(prop.photos) ? prop.photos[idx] : undefined;

      const url =
        (mls && pickBestUrl(mls.mixedSources, false)) ||
        (fallbackPropPhoto && pickBestUrl(fallbackPropPhoto.mixedSources, false)) ||
        sourceObj.url ||
        "";

      const thumbUrl = (mls && pickBestUrl(mls.mixedSources, true)) || sourceObj.url || url;
      const loc = photoLocById.get(photoId) ?? null;
      const room = roomByPhotoId.get(photoId) ?? null;

      photos.push({
        index: idx,
        id: photoId,
        url,
        fallbackUrl: sourceObj.url || url,
        thumbUrl,
        caption: (mls && mls.caption) || "",
        loc,
        roomTitle: (room && room.roomTitle) || null,
        floorId: (loc && loc.floorId) || (room && room.floorId) || null,
      });
    });
  } else if (Array.isArray(prop.mlsPhotos) && prop.mlsPhotos.length > 0) {
    prop.mlsPhotos.forEach((mls, idx) => {
      const photoId = mls.photoKey || `photo-${idx + 1}`;
      const loc = photoLocById.get(photoId) ?? null;
      const room = roomByPhotoId.get(photoId) ?? null;
      const url = pickBestUrl(mls.mixedSources, false) || "";
      photos.push({
        index: idx,
        id: photoId,
        url,
        fallbackUrl: url,
        thumbUrl: pickBestUrl(mls.mixedSources, true) || url,
        caption: mls.caption || "",
        loc,
        roomTitle: (room && room.roomTitle) || null,
        floorId: (loc && loc.floorId) || (room && room.floorId) || null,
      });
    });
  }

  if (!photos.length) {
    throw new Error("No photos were found in this file.");
  }

  // Build floors list joined with visualizations
  const vizByFloorId = new Map<string, RawVisualization>();
  if (Array.isArray(rm.visualizations)) {
    for (const viz of rm.visualizations) {
      if (viz && viz.floorId) {
        vizByFloorId.set(viz.floorId, viz);
      }
    }
  }

  const floors: FloorInfo[] = [];
  const boundsByFloorId = new Map<string, FloorBounds>();
  const rawFloors = Array.isArray(rm.floors) ? rm.floors : [];
  for (const f of rawFloors) {
    if (!f) continue;
    const floorId = f.id ?? "";
    const viz = vizByFloorId.get(floorId) ?? {};
    const media = extractFloorMedia(viz);
    if (media.bounds) boundsByFloorId.set(floorId, media.bounds);
    floors.push({
      id: floorId,
      name: f.name || "Floor",
      sqft: f.sqft || null,
      entrancePanoId: f.entrancePanoId || null,
      primarySrc: media.primarySrc,
      fallbackSrc: media.fallbackSrc,
      aspect: media.aspect,
      bounds: media.bounds,
    });
  }

  if (!floors.length && Array.isArray(rm.visualizations)) {
    rm.visualizations.forEach((viz, idx) => {
      if (!viz) return;
      const fid = viz.floorId || `floor-${idx + 1}`;
      const media = extractFloorMedia(viz);
      if (media.bounds) boundsByFloorId.set(fid, media.bounds);
      floors.push({
        id: fid,
        name: `Floor ${idx + 1}`,
        sqft: null,
        entrancePanoId: null,
        primarySrc: media.primarySrc,
        fallbackSrc: media.fallbackSrc,
        aspect: media.aspect,
        bounds: media.bounds,
      });
    });
  }

  // Build 3D panoramas + world-to-floor-plan positions
  const worldLocByPanoId = new Map<string, RawPanoWorldLoc>();
  if (rm.panoLoc && Array.isArray(rm.panoLoc.world)) {
    for (const w of rm.panoLoc.world) {
      if (w && w.panoId) {
        worldLocByPanoId.set(w.panoId, w);
      }
    }
  }

  const panos: PanoItem[] = [];
  if (Array.isArray(rm.panos)) {
    for (const p of rm.panos) {
      if (!p || !p.entityId) continue;
      const w = worldLocByPanoId.get(p.entityId) ?? null;
      const floorBounds = p.floorId ? boundsByFloorId.get(p.floorId) : undefined;
      const bounds = floorBounds ?? floors[0]?.bounds ?? null;
      let position: Point2D | null = null;
      if (w && isPoint2D(w.center) && bounds) {
        const dx = bounds.xMax - bounds.xMin;
        const dy = bounds.yMax - bounds.yMin;
        if (dx > 0 && dy > 0) {
          position = {
            x: ((w.center.x - bounds.xMin) / dx) * 100,
            y: ((bounds.yMax - w.center.y) / dy) * 100,
          };
        }
      }
      const tex = p.textureFileUrls ?? {};
      const destinations: PanoDestination[] = Array.isArray(p.destinations)
        ? p.destinations.map((d) => ({
            destId: d.destEntityId ?? "",
            title: d.title || "Next",
            departureAngle: typeof d.departureAngle === "number" ? d.departureAngle : 0,
            panoRelativeAngle: typeof d.panoRelativeAngle === "number" ? d.panoRelativeAngle : 0,
          }))
        : [];

      panos.push({
        id: p.entityId,
        floorId: p.floorId || floors[0]?.id || null,
        title: p.title || "Room",
        startAngle: typeof p.startAngle === "number" ? p.startAngle : 0,
        fov: typeof p.fov === "number" ? p.fov : 90,
        horizontalAngle: w && typeof w.horizontalAngle === "number" ? w.horizontalAngle : null,
        order: w && typeof w.order === "number" ? w.order : 999,
        position,
        pano8k: tex.pano8k || "",
        pano4k: tex.pano4k || tex.pano512 || "",
        pano512: tex.pano512 || tex.pano4k || tex.pano8k || "",
        thumbnail: tex.thumbnail || "",
        destinations,
      });
    }
  }

  const address =
    (prop.address && prop.address.streetAddress) ||
    (prop.isUndisclosedAddress ? "Undisclosed Address" : "Zillow Listing");

  const agentName =
    (prop.attributionInfo && prop.attributionInfo.agentName) ||
    (prop.postingContact && prop.postingContact.name) ||
    null;

  return {
    property: {
      address,
      price: prop.price || null,
      bedrooms: prop.bedrooms != null ? prop.bedrooms : null,
      bathrooms: prop.bathrooms != null ? prop.bathrooms : null,
      sqft: prop.livingAreaValue || null,
      agentName,
      agentPhotoUrl: payload.agentPhotoUrl || null,
      brokerName: (prop.attributionInfo && prop.attributionInfo.brokerName) || null,
      defaultStartingFloor: rm.defaultStartingFloor || floors[0]?.id || null,
    },
    photos,
    floors,
    panos,
  };
}
