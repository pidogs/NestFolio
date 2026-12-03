import "@photo-sphere-viewer/core/index.css";
import "@photo-sphere-viewer/markers-plugin/index.css";
import "./styles/base.css";
import "./styles/upload.css";
import "./styles/layout.css";
import "./styles/photo-stage.css";
import "./styles/sidebar.css";
import "./styles/floorplan-fullscreen.css";
import "./styles/panorama.css";
import "./styles/responsive.css";

import { getDom, state } from "./state";
import { extractImxPayload, normalizeImxData } from "./parser";
import {
  detectUploadKind,
  loadArchiveZip,
  revokeArchiveObjectUrls,
} from "./archiveLoader";
import {
  renderPropertyMetadata,
  buildFilmstrip,
  selectPhoto,
  renderCurrentPhoto,
  bindPhotoViewerEvents,
} from "./photoViewer";
import {
  setFloorplanCallbacks,
  renderFloorTabs,
  loadFloorImage,
  renderOverlay,
  fitStageToViewport,
  setZoom,
  resetZoomAndPan,
  bindFloorplanEvents,
} from "./floorplan";
import {
  loadPano,
  stepTowardForwardArrow,
  rotateByDelta,
  resizePanoViewer,
  destroyPanoViewer,
  bindPanoViewerEvents,
} from "./panoViewer";
import type { NormalizedImxData, ViewerMode } from "./types";

function showError(msg: string): void {
  const el = getDom();
  el.uploadError.textContent = msg;
  el.uploadError.classList.remove("hidden");
}

function clearError(): void {
  const el = getDom();
  el.uploadError.textContent = "";
  el.uploadError.classList.add("hidden");
}

export function setMode(mode: ViewerMode): void {
  const el = getDom();
  if (mode === "3d" && (!state.panos || !state.panos.length)) return;
  state.mode = mode;

  el.tabPhotos.classList.toggle("active", mode === "photos");
  el.tabPhotos.setAttribute("aria-selected", String(mode === "photos"));
  el.tabFloorplan.classList.toggle("active", mode === "floorplan");
  el.tabFloorplan.setAttribute("aria-selected", String(mode === "floorplan"));
  el.tab3d.classList.toggle("active", mode === "3d");
  el.tab3d.setAttribute("aria-selected", String(mode === "3d"));

  el.mainContent.classList.toggle("mode-floorplan", mode === "floorplan");
  el.mainContent.classList.toggle("mode-3d", mode === "3d");
  el.panoPane.classList.toggle("hidden", mode !== "3d");

  if (mode === "floorplan") {
    el.mainContent.classList.remove("sidebar-collapsed");
    state.sidebarCollapsed = false;
  }

  if (mode === "3d") {
    el.sidebarInstruction.textContent = "Jump to a room by tapping on a blue circle";
    el.fpPreviewCard.classList.add("hidden");
    if (!state.currentPanoId && state.panos.length) {
      const floor = state.floors.find((f) => f.id === state.currentFloorId) || state.floors[0];
      const startId = (floor && floor.entrancePanoId) || state.panos[0].id;
      void loadPano(startId);
    } else {
      renderOverlay();
      requestAnimationFrame(() => resizePanoViewer());
    }
  } else {
    el.sidebarInstruction.textContent =
      mode === "floorplan" && state.panos && state.panos.length
        ? "Tap a green square for photos or a blue circle for 3D"
        : "Jump to a photo by tapping on a green square";
    renderCurrentPhoto();
  }

  requestAnimationFrame(() => fitStageToViewport());
}

function initViewer(data: NormalizedImxData): void {
  const el = getDom();

  destroyPanoViewer();

  state.property = data.property;
  state.photos = data.photos;
  state.floors = data.floors;
  state.panos = data.panos || [];
  state.currentFloorId = data.property.defaultStartingFloor;
  state.currentPanoId = null;
  state.hoveredPhotoIndex = null;
  state.zoom = 1;
  state.panX = 0;
  state.panY = 0;

  // Enable or disable 3D Home tab based on whether panos exist
  const hasPanos = state.panos.length > 0;
  el.tab3d.disabled = !hasPanos;
  el.tab3d.classList.toggle("disabled", !hasPanos);
  el.tab3d.title = hasPanos ? "Explore 3D Home tour" : "No 3D panoramas in this file";

  // Start on the first mapped photo if one exists, otherwise photo 0
  const firstMappedIdx = state.photos.findIndex((p) => p.loc);
  state.currentPhotoIndex = firstMappedIdx >= 0 ? firstMappedIdx : 0;

  renderPropertyMetadata();
  renderFloorTabs();
  buildFilmstrip();

  el.uploadScreen.classList.add("hidden");
  el.viewerApp.classList.remove("hidden");

  const activePhoto = state.photos[state.currentPhotoIndex];
  if (activePhoto && activePhoto.floorId) {
    state.currentFloorId = activePhoto.floorId;
  }

  setMode("photos");
  loadFloorImage(state.currentFloorId);
  renderCurrentPhoto();
}

function loadRawText(rawText: string): void {
  clearError();
  try {
    const payload = extractImxPayload(rawText);
    const data = normalizeImxData(payload);
    revokeArchiveObjectUrls();
    initViewer(data);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    showError(message || "Failed to load file.");
    if (!getDom().viewerApp.classList.contains("hidden")) {
      alert("Error loading file: " + message);
    }
  }
}

async function handleFile(file: File | undefined): Promise<void> {
  if (!file) return;
  clearError();
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const kind = detectUploadKind(bytes);

    if (kind === "zip") {
      const data = loadArchiveZip(bytes);
      initViewer(data);
      return;
    }

    if (kind === "json" || kind === "html") {
      const text = new TextDecoder("utf-8").decode(bytes);
      loadRawText(text);
      return;
    }

    throw new Error(
      "Unsupported file format. Expected a NestFolio ZIP archive or Zillow JSON/HTML listing file."
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    showError(message || "Could not load the selected file.");
    if (!getDom().viewerApp.classList.contains("hidden")) {
      alert("Error loading file: " + message);
    }
  }
}

function bindSplitDivider(): void {
  const el = getDom();
  const divider = el.splitDivider;
  if (!divider) return;

  const MIN_SIDEBAR_PX = 280;
  const MIN_PHOTO_PX = 320;
  const MAX_SIDEBAR_RATIO = 0.65;
  let resizing = false;

  function applySidebarWidth(desiredPx: number): void {
    const containerW = el.mainContent.clientWidth;
    if (!containerW) return;
    const dividerW = divider.offsetWidth || 8;
    const maxSidebar = Math.min(
      Math.round(containerW * MAX_SIDEBAR_RATIO),
      containerW - MIN_PHOTO_PX - dividerW
    );
    const clamped = Math.max(MIN_SIDEBAR_PX, Math.min(maxSidebar, desiredPx));
    el.sidebarPane.style.flex = `0 0 ${Math.round(clamped)}px`;
  }

  divider.addEventListener("pointerdown", (e: PointerEvent) => {
    if (e.button !== 0) return;
    resizing = true;
    divider.classList.add("dragging");
    document.body.classList.add("resizing-split");
    divider.setPointerCapture(e.pointerId);
  });

  divider.addEventListener("pointermove", (e: PointerEvent) => {
    if (!resizing) return;
    const rect = el.mainContent.getBoundingClientRect();
    const desiredSidebarW = rect.right - e.clientX;
    applySidebarWidth(desiredSidebarW);
  });

  function stopResize(e?: PointerEvent): void {
    if (!resizing) return;
    resizing = false;
    divider.classList.remove("dragging");
    document.body.classList.remove("resizing-split");
    if (e && divider.hasPointerCapture(e.pointerId)) {
      divider.releasePointerCapture(e.pointerId);
    }
    fitStageToViewport();
    if (state.mode === "3d") {
      resizePanoViewer();
    }
  }

  divider.addEventListener("pointerup", stopResize);
  divider.addEventListener("pointercancel", stopResize);

  // Double-click resets to the default 38% split
  divider.addEventListener("dblclick", () => {
    el.sidebarPane.style.flex = "";
    requestAnimationFrame(() => {
      fitStageToViewport();
      if (state.mode === "3d") {
        resizePanoViewer();
      }
    });
  });

  // Accessible keyboard resizing when divider is focused
  divider.addEventListener("keydown", (e: KeyboardEvent) => {
    const currentW = el.sidebarPane.getBoundingClientRect().width;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      applySidebarWidth(currentW + 24);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      applySidebarWidth(currentW - 24);
    } else if (e.key === "Home") {
      e.preventDefault();
      el.sidebarPane.style.flex = "";
    }
  });
}

function bindUploadAndShellEvents(): void {
  const el = getDom();

  el.dropZone.addEventListener("click", () => el.fileInput.click());
  el.dropZone.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      el.fileInput.click();
    }
  });

  el.dropZone.addEventListener("dragover", (e: DragEvent) => {
    e.preventDefault();
    el.dropZone.classList.add("drag-over");
  });

  el.dropZone.addEventListener("dragleave", () => {
    el.dropZone.classList.remove("drag-over");
  });

  el.dropZone.addEventListener("drop", (e: DragEvent) => {
    e.preventDefault();
    el.dropZone.classList.remove("drag-over");
    const file = e.dataTransfer?.files?.[0];
    if (file) void handleFile(file);
  });

  el.fileInput.addEventListener("change", (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void handleFile(file);
    input.value = "";
  });

  el.reloadFileInput.addEventListener("change", (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void handleFile(file);
    input.value = "";
  });

  el.loadNewBtn.addEventListener("click", () => el.reloadFileInput.click());

  el.togglePasteBtn.addEventListener("click", () => {
    el.pasteContainer.classList.toggle("hidden");
    if (!el.pasteContainer.classList.contains("hidden")) {
      el.pasteInput.focus();
    }
  });

  el.loadPasteBtn.addEventListener("click", () => {
    const text = el.pasteInput.value;
    if (!text.trim()) {
      showError("Please paste the JSON text first.");
      return;
    }
    loadRawText(text);
  });

  el.tabPhotos.addEventListener("click", () => setMode("photos"));
  el.tabFloorplan.addEventListener("click", () => setMode("floorplan"));
  el.tab3d.addEventListener("click", () => setMode("3d"));
  el.expandFloorplanBtn.addEventListener("click", () => {
    setMode(state.mode === "floorplan" ? "photos" : "floorplan");
  });
  el.fpPreviewOpenBtn.addEventListener("click", () => setMode("photos"));

  el.toggleSidebarBtn.addEventListener("click", () => {
    if (state.mode === "floorplan") {
      setMode("photos");
      return;
    }
    state.sidebarCollapsed = !state.sidebarCollapsed;
    el.mainContent.classList.toggle("sidebar-collapsed", state.sidebarCollapsed);
    requestAnimationFrame(() => {
      if (!state.sidebarCollapsed) {
        fitStageToViewport();
      }
      if (state.mode === "3d") {
        resizePanoViewer();
      }
    });
  });

  bindSplitDivider();

  document.addEventListener("keydown", (e: KeyboardEvent) => {
    if (el.viewerApp.classList.contains("hidden")) return;
    if (
      e.target instanceof Element &&
      (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")
    ) {
      return;
    }

    if (state.mode === "3d") {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        e.preventDefault();
        rotateByDelta(-15);
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        e.preventDefault();
        rotateByDelta(15);
      } else if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
        e.preventDefault();
        stepTowardForwardArrow();
      }
      return;
    }

    if (e.key === "ArrowLeft") {
      e.preventDefault();
      selectPhoto(state.currentPhotoIndex - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      selectPhoto(state.currentPhotoIndex + 1);
    } else if (e.key === "+" || e.key === "=") {
      setZoom(state.zoom + 0.2);
    } else if (e.key === "-") {
      setZoom(state.zoom - 0.2);
    } else if (e.key === "0") {
      resetZoomAndPan();
    }
  });
}

function init(): void {
  setFloorplanCallbacks({
    setMode,
    selectPhoto,
    loadPano: (panoId: string) => {
      void loadPano(panoId);
    },
  });

  bindUploadAndShellEvents();
  bindPhotoViewerEvents();
  bindPanoViewerEvents();
  bindFloorplanEvents();
}

if (document.readyState !== "loading") {
  init();
} else {
  document.addEventListener("DOMContentLoaded", init);
}
