import {
  EquirectangularAdapter,
  SYSTEM,
  Viewer,
  utils,
  type EquirectangularPanorama,
  type PanoData,
  type PanoDataProvider,
  type TextureData,
} from "@photo-sphere-viewer/core";
import type { Texture } from "three";
import { MarkersPlugin, type MarkerConfig } from "@photo-sphere-viewer/markers-plugin";
import { state, getDom, escapeHtml, getPanoById } from "./state";
import { renderFloorTabs, loadFloorImage, renderOverlay, updatePanoViewCone } from "./floorplan";
import type { PanoDestination, PanoItem } from "./types";

type EquirectangularTextureData = TextureData<Texture, string | EquirectangularPanorama, PanoData>;

const MAX_SLICE_ANGLE = 45;
const DEFAULT_ZOOM_LVL = 35;
const MIN_FOV = 25;
const MAX_FOV = 105;
const MARKER_PITCH_DEG = -30;

const prefetchedUrls = new Set<string>();

/**
 * Equirectangular adapter that decodes images off the main thread via createImageBitmap
 * so loading 4K/8K panoramas never freezes camera dragging.
 */
class AsyncEquirectangularAdapter extends EquirectangularAdapter {
  override async loadTexture(
    panorama: string | EquirectangularPanorama,
    loader = false,
    newPanoData?: PanoData | PanoDataProvider,
    useXmpPanoData = false
  ): Promise<EquirectangularTextureData> {
    if (typeof createImageBitmap !== "function" || typeof panorama !== "string") {
      return super.loadTexture(panorama, loader, newPanoData, useXmpPanoData);
    }

    let blob: Blob;
    try {
      blob = await this.viewer.textureLoader.loadFile(panorama, undefined, panorama);
    } catch (err) {
      // If /__pano-proxy is unavailable on a static host, fall back to direct URL
      const directUrl = extractDirectUrlFromProxy(panorama);
      if (directUrl) {
        blob = await this.viewer.textureLoader.loadFile(directUrl, undefined, directUrl);
      } else {
        throw err;
      }
    }
    let bitmap = await createImageBitmap(blob);

    if (bitmap.width > SYSTEM.maxTextureWidth) {
      const ratio = SYSTEM.maxTextureWidth / bitmap.width;
      const targetW = Math.floor(bitmap.width * ratio);
      const targetH = Math.floor(bitmap.height * ratio);
      bitmap.close();
      bitmap = await createImageBitmap(blob, {
        resizeWidth: targetW,
        resizeHeight: targetH,
        resizeQuality: "high",
      });
    }

    const panoData = utils.mergePanoData(bitmap.width, bitmap.height);
    const texture = utils.createTexture(bitmap);
    return {
      panorama,
      texture,
      panoData,
      cacheKey: panorama,
    };
  }

  override disposeTexture(textureData: EquirectangularTextureData): void {
    const img = textureData.texture.image;
    super.disposeTexture(textureData);
    if (typeof ImageBitmap !== "undefined" && img instanceof ImageBitmap) {
      img.close();
    }
  }
}

let viewer: Viewer | null = null;
let markersPlugin: MarkersPlugin | null = null;
let viewerReady = false;
let isStepping = false;
let loadToken = 0;
let eventsBound = false;

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

const PANO_PROXY_PREFIX =
  (import.meta.env.VITE_PANO_PROXY_URL as string | undefined) || "/__pano-proxy?url=";

function resolvePanoUrl(url: string | null | undefined): string {
  if (!url) return "";
  if (
    /^https?:\/\//i.test(url) &&
    typeof window !== "undefined" &&
    (window.location.protocol === "http:" || window.location.protocol === "https:")
  ) {
    return `${PANO_PROXY_PREFIX}${encodeURIComponent(url)}`;
  }
  return url;
}

function extractDirectUrlFromProxy(url: string): string | null {
  if (!url.startsWith(PANO_PROXY_PREFIX)) return null;
  try {
    return decodeURIComponent(url.slice(PANO_PROXY_PREFIX.length));
  } catch {
    return null;
  }
}

function warmHttpCache(url: string | null | undefined): void {
  const resolved = resolvePanoUrl(url);
  if (!resolved || prefetchedUrls.has(resolved)) return;
  prefetchedUrls.add(resolved);
  void fetch(resolved).catch(() => {
    prefetchedUrls.delete(resolved);
  });
}

function getHiResUrl(pano: PanoItem | null): string {
  return (pano && (pano.pano8k || pano.pano4k || pano.pano512)) || "";
}

function findClosestDestination(pano: PanoItem, yawDeg: number): PanoDestination | null {
  if (!Array.isArray(pano.destinations) || !pano.destinations.length) {
    return null;
  }

  let bestDest: PanoDestination | null = null;
  let bestDiff = Infinity;
  for (const dest of pano.destinations) {
    if (!getPanoById(dest.destId)) continue;
    const diff = Math.abs(normalizeAngle(dest.departureAngle - yawDeg));
    if (diff < bestDiff) {
      bestDiff = diff;
      bestDest = dest;
    }
  }

  return bestDest && bestDiff <= MAX_SLICE_ANGLE ? bestDest : null;
}

function buildPanoMarkers(pano: PanoItem): MarkerConfig[] {
  if (!Array.isArray(pano.destinations)) return [];

  const markers: MarkerConfig[] = [];
  for (const dest of pano.destinations) {
    if (!getPanoById(dest.destId)) continue;

    const titleEscaped = escapeHtml(dest.title);
    const html = `
      <button type="button" class="sv-arrow-btn" title="Step to ${titleEscaped}" aria-label="Step to ${titleEscaped}">
        <span class="sv-arrow-label">${titleEscaped}</span>
        <span class="sv-arrow-disc" aria-hidden="true">
          <svg class="sv-arrow-chevron" viewBox="0 0 64 64" aria-hidden="true">
            <path d="M16 40 L32 22 L48 40"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="6"
                  stroke-linecap="round"
                  stroke-linejoin="round" />
          </svg>
        </span>
      </button>
    `;

    markers.push({
      id: `dest-${dest.destId}`,
      position: {
        yaw: degToRad(dest.departureAngle),
        pitch: degToRad(MARKER_PITCH_DEG),
      },
      html,
      size: { width: 76, height: 76 },
      anchor: "center center",
      data: { dest },
    });
  }

  return markers;
}

function renderStepChips(pano: PanoItem): void {
  const el = getDom();
  el.panoStepChips.innerHTML = "";

  if (!Array.isArray(pano.destinations)) return;

  for (const dest of pano.destinations) {
    if (!getPanoById(dest.destId)) continue;

    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "pano-step-chip";
    chip.innerHTML = `<span>&#8593;</span><span>${escapeHtml(dest.title)}</span>`;
    chip.addEventListener("click", () => {
      void stepToDestination(dest);
    });
    el.panoStepChips.appendChild(chip);
  }
}

function preloadNeighbors(pano: PanoItem): void {
  if (!Array.isArray(pano.destinations)) return;
  for (const dest of pano.destinations) {
    const neighbor = getPanoById(dest.destId);
    if (neighbor) {
      warmHttpCache(neighbor.pano512 || getHiResUrl(neighbor));
    }
  }
}

function waitForViewerReady(instance: Viewer): Promise<void> {
  return new Promise<void>((resolve) => {
    const onReady = (): void => {
      viewerReady = true;
      instance.removeEventListener("panorama-error", onError);
      resolve();
    };
    const onError = (): void => {
      instance.removeEventListener("ready", onReady);
      resolve();
    };
    instance.addEventListener("ready", onReady, { once: true });
    instance.addEventListener("panorama-error", onError, { once: true });
  });
}

function bindViewerInstanceEvents(instance: Viewer, markers: MarkersPlugin | null): void {
  instance.addEventListener("position-updated", (e) => {
    state.panoYaw = normalizeAngle(radToDeg(e.position.yaw));
    state.panoPitch = radToDeg(e.position.pitch);
    if (state.mode === "3d") {
      updatePanoViewCone();
    }
  });

  instance.addEventListener("click", (e) => {
    if (e.data.rightclick || e.data.marker || isStepping) return;
    const pano = getPanoById(state.currentPanoId);
    if (!pano) return;

    const clickYaw = normalizeAngle(radToDeg(e.data.yaw));
    const dest = findClosestDestination(pano, clickYaw);
    if (dest) {
      void stepToDestination(dest);
    }
  });

  if (markers) {
    markers.addEventListener("select-marker", (e) => {
      if (e.rightClick || isStepping) return;
      const data = e.marker.data as { dest?: PanoDestination } | null | undefined;
      const dest = data?.dest;
      if (dest && getPanoById(dest.destId)) {
        void stepToDestination(dest);
      }
    });
  }
}

function computePreservedYaw(
  prevPano: PanoItem | null,
  nextPano: PanoItem,
  currentYaw: number,
  dest?: PanoDestination
): number {
  if (!prevPano) {
    return normalizeAngle(nextPano.startAngle || 0);
  }
  if (prevPano.id === nextPano.id) {
    return normalizeAngle(currentYaw);
  }
  if (prevPano.horizontalAngle != null && nextPano.horizontalAngle != null) {
    return normalizeAngle(currentYaw + (nextPano.horizontalAngle - prevPano.horizontalAngle));
  }
  const link = dest ?? prevPano.destinations.find((d) => d.destId === nextPano.id);
  if (link) {
    return normalizeAngle(currentYaw + (link.panoRelativeAngle || 0));
  }
  return normalizeAngle(currentYaw);
}

async function stepToDestination(dest: PanoDestination): Promise<void> {
  if (isStepping) return;
  const targetPano = getPanoById(dest.destId);
  if (!targetPano) return;

  isStepping = true;
  try {
    await loadPano(targetPano.id, undefined, undefined, undefined, dest);
  } finally {
    isStepping = false;
  }
}

async function upgradePanoInBackground(
  token: number,
  hiResUrl: string,
  fallbackUrl: string | null
): Promise<void> {
  const el = getDom();
  try {
    if (token !== loadToken || !viewer) return;
    // Omit position & zoom so PSV swaps the texture in-place without calling
    // stopAll() or snapping the camera back to an earlier angle.
    try {
      await viewer.setPanorama(hiResUrl, {
        transition: false,
        showLoader: false,
      });
    } catch {
      if (fallbackUrl && token === loadToken && viewer) {
        await viewer.setPanorama(fallbackUrl, {
          transition: false,
          showLoader: false,
        });
      }
    }
  } catch {
    // Keep preview texture if hi-res upgrade fails
  } finally {
    if (token === loadToken) {
      el.panoLoadingPill.classList.add("hidden");
    }
  }
}

/**
 * Load a panorama into the Photo Sphere Viewer and progressively upgrade to 4K/8K.
 */
export async function loadPano(
  panoId: string | null,
  overrideYaw?: number,
  overrideZoom?: number,
  overridePitch?: number,
  stepDest?: PanoDestination
): Promise<void> {
  const el = getDom();
  const pano = getPanoById(panoId) || state.panos[0];
  if (!pano) return;

  const token = ++loadToken;
  const prevPano = viewer ? getPanoById(state.currentPanoId) : null;

  const initialUrl = resolvePanoUrl(pano.pano512 || pano.pano4k || pano.pano8k);
  const hiResUrl = resolvePanoUrl(pano.pano8k || pano.pano4k);
  const resolvedPano4k = resolvePanoUrl(pano.pano4k);
  const fallbackUrl = resolvedPano4k && resolvedPano4k !== hiResUrl ? resolvedPano4k : null;

  if (!initialUrl) {
    state.currentPanoId = pano.id;
    markersPlugin?.clearMarkers();
    el.panoLoadingPill.classList.add("hidden");
    return;
  }

  // Pre-fetch preview blob before reading live camera position so any user drag
  // during network fetch is preserved rather than snapped back.
  if (viewer) {
    try {
      await viewer.textureLoader.loadFile(initialUrl, undefined, initialUrl);
    } catch {
      // Let setPanorama handle any fetch error
    }
    if (token !== loadToken) return;
  }

  const currentPos = viewer && viewerReady ? viewer.getPosition() : null;
  const currentYaw = currentPos ? normalizeAngle(radToDeg(currentPos.yaw)) : state.panoYaw;
  const currentPitch = currentPos ? radToDeg(currentPos.pitch) : state.panoPitch;
  const currentZoom = viewer ? viewer.getZoomLevel() : DEFAULT_ZOOM_LVL;

  const targetYaw =
    typeof overrideYaw === "number"
      ? normalizeAngle(overrideYaw)
      : computePreservedYaw(prevPano, pano, currentYaw, stepDest);
  const targetPitch =
    typeof overridePitch === "number" ? overridePitch : viewer ? currentPitch : 0;
  const targetZoom =
    typeof overrideZoom === "number"
      ? Math.max(0, Math.min(100, overrideZoom))
      : viewer
        ? currentZoom
        : DEFAULT_ZOOM_LVL;

  state.currentPanoId = pano.id;
  state.panoYaw = targetYaw;
  state.panoPitch = targetPitch;

  if (pano.floorId && pano.floorId !== state.currentFloorId) {
    state.currentFloorId = pano.floorId;
    renderFloorTabs();
    loadFloorImage(state.currentFloorId);
  }

  el.panoRoomPill.textContent = pano.title || "3D Home";
  renderStepChips(pano);
  renderOverlay();

  const shouldUpgrade = Boolean(hiResUrl && hiResUrl !== initialUrl);
  if (shouldUpgrade) {
    el.panoLoadingPill.textContent = pano.pano8k ? "Loading 8K..." : "Loading 4K...";
    el.panoLoadingPill.classList.remove("hidden");
  } else {
    el.panoLoadingPill.classList.add("hidden");
  }

  const markers = buildPanoMarkers(pano);

  try {
    if (!viewer) {
      viewerReady = false;
      const instance = new Viewer({
        container: el.panoPsvContainer,
        adapter: AsyncEquirectangularAdapter.withConfig({ useXmpData: false }),
        navbar: false,
        keyboard: false,
        defaultZoomLvl: targetZoom,
        minFov: MIN_FOV,
        maxFov: MAX_FOV,
        defaultYaw: degToRad(targetYaw),
        defaultPitch: degToRad(targetPitch),
        panorama: initialUrl,
        plugins: [MarkersPlugin.withConfig({ clickEventOnMarker: false })],
      });
      viewer = instance;
      markersPlugin = instance.getPlugin<MarkersPlugin>(MarkersPlugin.id);
      bindViewerInstanceEvents(instance, markersPlugin);

      await waitForViewerReady(instance);
      if (token !== loadToken || viewer !== instance) return;
      if (viewerReady) {
        markersPlugin?.setMarkers(markers);
      }
    } else {
      const ok = await viewer.setPanorama(initialUrl, {
        position: { yaw: degToRad(targetYaw), pitch: degToRad(targetPitch) },
        zoom: targetZoom,
        transition: false,
        showLoader: false,
      });
      if (token !== loadToken || !viewer || !ok) return;
      markersPlugin?.setMarkers(markers);
    }

    preloadNeighbors(pano);

    if (shouldUpgrade && token === loadToken && viewer) {
      // Run hi-res upgrade in the background so stepping and dragging stay responsive
      void upgradePanoInBackground(token, hiResUrl, fallbackUrl);
    }
  } catch {
    if (token === loadToken) {
      el.panoLoadingPill.classList.add("hidden");
    }
  }
}

/**
 * Step along the closest destination within MAX_SLICE_ANGLE of the current forward yaw.
 */
export function stepTowardForwardArrow(): void {
  if (isStepping) return;
  const pano = getPanoById(state.currentPanoId);
  if (!pano) return;

  const bestDest = findClosestDestination(pano, state.panoYaw);
  if (bestDest) {
    void stepToDestination(bestDest);
  }
}

/**
 * Rotate the 3D panorama camera horizontally by a delta in degrees.
 */
export function rotateByDelta(deltaYawDeg: number): void {
  const nextYaw = normalizeAngle(state.panoYaw + deltaYawDeg);
  state.panoYaw = nextYaw;
  if (viewer && viewerReady) {
    viewer.rotate({
      yaw: degToRad(nextYaw),
      pitch: degToRad(state.panoPitch),
    });
  } else if (state.mode === "3d") {
    updatePanoViewCone();
  }
}

/**
 * Sync Photo Sphere Viewer dimensions to its container.
 */
export function resizePanoViewer(): void {
  if (viewer) {
    viewer.autoSize();
  }
}

/**
 * Tear down the active Photo Sphere Viewer instance and clear cached state.
 */
export function destroyPanoViewer(): void {
  loadToken++;
  isStepping = false;
  viewerReady = false;
  markersPlugin = null;

  if (viewer) {
    viewer.destroy();
    viewer = null;
  }

  prefetchedUrls.clear();
  const el = getDom();
  el.panoStepChips.innerHTML = "";
  el.panoLoadingPill.classList.add("hidden");
}

/**
 * Bind container-level DOM events (fullscreen toggle and viewport resize observation).
 */
export function bindPanoViewerEvents(): void {
  if (eventsBound) return;
  eventsBound = true;

  const el = getDom();

  el.panoFullscreenBtn.addEventListener("click", () => {
    if (!document.fullscreenElement) {
      el.panoPane.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => resizePanoViewer());
    ro.observe(el.panoViewport);
  } else {
    window.addEventListener("resize", resizePanoViewer);
  }
}
