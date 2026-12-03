import type { AppState, DomElements, PanoItem } from "./types";

export const state: AppState = {
  property: null,
  photos: [],
  floors: [],
  panos: [],
  currentPhotoIndex: 0,
  currentFloorId: null,
  currentPanoId: null,
  panoYaw: 0,
  panoPitch: 0,
  mode: "photos",
  sidebarCollapsed: false,
  filmstripOpen: false,
  hoveredPhotoIndex: null,
  zoom: 1,
  panX: 0,
  panY: 0,
  photoZoom: 1,
  photoPanX: 0,
  photoPanY: 0,
  floorAspect: 4 / 3,
};

function requireElement<T extends Element>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required DOM element: #${id}`);
  }
  return el as unknown as T;
}

let cachedDom: DomElements | null = null;

export function getDom(): DomElements {
  if (cachedDom) return cachedDom;
  cachedDom = {
    uploadScreen: requireElement<HTMLElement>("upload-screen"),
    dropZone: requireElement<HTMLElement>("drop-zone"),
    fileInput: requireElement<HTMLInputElement>("file-input"),
    reloadFileInput: requireElement<HTMLInputElement>("reload-file-input"),
    togglePasteBtn: requireElement<HTMLButtonElement>("toggle-paste-btn"),
    pasteContainer: requireElement<HTMLElement>("paste-container"),
    pasteInput: requireElement<HTMLTextAreaElement>("paste-input"),
    loadPasteBtn: requireElement<HTMLButtonElement>("load-paste-btn"),
    uploadError: requireElement<HTMLElement>("upload-error"),

    viewerApp: requireElement<HTMLElement>("viewer-app"),
    headerAddress: requireElement<HTMLElement>("header-address"),
    tabPhotos: requireElement<HTMLButtonElement>("tab-photos"),
    tabFloorplan: requireElement<HTMLButtonElement>("tab-floorplan"),
    tab3d: requireElement<HTMLButtonElement>("tab-3d"),
    loadNewBtn: requireElement<HTMLButtonElement>("load-new-btn"),

    mainContent: requireElement<HTMLElement>("main-content"),
    photoPane: requireElement<HTMLElement>("photo-pane"),
    photoStage: requireElement<HTMLElement>("photo-stage"),
    photoZoomReset: requireElement<HTMLButtonElement>("photo-zoom-reset"),
    panoPane: requireElement<HTMLElement>("pano-pane"),
    panoViewport: requireElement<HTMLElement>("pano-viewport"),
    panoPsvContainer: requireElement<HTMLElement>("pano-psv-container"),
    panoRoomPill: requireElement<HTMLElement>("pano-room-pill"),
    panoLoadingPill: requireElement<HTMLElement>("pano-loading-pill"),
    panoFullscreenBtn: requireElement<HTMLButtonElement>("pano-fullscreen-btn"),
    panoStepChips: requireElement<HTMLElement>("pano-step-chips"),
    splitDivider: requireElement<HTMLElement>("split-divider"),
    agentOverlay: requireElement<HTMLElement>("agent-overlay"),
    agentAvatar: requireElement<HTMLElement>("agent-avatar"),
    agentName: requireElement<HTMLElement>("agent-name"),
    mainPhoto: requireElement<HTMLImageElement>("main-photo"),
    prevPhotoBtn: requireElement<HTMLButtonElement>("prev-photo-btn"),
    nextPhotoBtn: requireElement<HTMLButtonElement>("next-photo-btn"),
    fullscreenBtn: requireElement<HTMLButtonElement>("fullscreen-btn"),
    photoRoomName: requireElement<HTMLElement>("photo-room-name"),
    photoCounterSep: requireElement<HTMLElement>("photo-counter-sep"),
    photoCounter: requireElement<HTMLElement>("photo-counter"),
    filmstripToggleBtn: requireElement<HTMLButtonElement>("filmstrip-toggle-btn"),
    filmstrip: requireElement<HTMLElement>("filmstrip"),

    sidebarPane: requireElement<HTMLElement>("sidebar-pane"),
    sidebarSqft: requireElement<HTMLElement>("sidebar-sqft"),
    sidebarPriceBeds: requireElement<HTMLElement>("sidebar-price-beds"),
    sidebarInstruction: requireElement<HTMLElement>("sidebar-instruction"),
    floorSelector: requireElement<HTMLElement>("floor-selector"),
    resetZoomBtn: requireElement<HTMLButtonElement>("reset-zoom-btn"),
    expandFloorplanBtn: requireElement<HTMLButtonElement>("expand-floorplan-btn"),
    floorplanViewport: requireElement<HTMLElement>("floorplan-viewport"),
    floorplanCanvas: requireElement<HTMLElement>("floorplan-canvas"),
    floorplanStage: requireElement<HTMLElement>("floorplan-stage"),
    floorplanImg: requireElement<HTMLImageElement>("floorplan-img"),
    floorplanOverlay: requireElement<SVGSVGElement>("floorplan-overlay"),
    pinTooltip: requireElement<HTMLElement>("pin-tooltip"),
    unmappedNotice: requireElement<HTMLElement>("unmapped-notice"),
    zoomOutBtn: requireElement<HTMLButtonElement>("zoom-out-btn"),
    zoomInBtn: requireElement<HTMLButtonElement>("zoom-in-btn"),
    zoomSlider: requireElement<HTMLInputElement>("zoom-slider"),

    fpPreviewCard: requireElement<HTMLElement>("fp-preview-card"),
    fpPreviewImg: requireElement<HTMLImageElement>("fp-preview-img"),
    fpPreviewTitle: requireElement<HTMLElement>("fp-preview-title"),
    fpPreviewOpenBtn: requireElement<HTMLButtonElement>("fp-preview-open-btn"),

    sidebarLister: requireElement<HTMLElement>("sidebar-lister"),
    toggleSidebarBtn: requireElement<HTMLButtonElement>("toggle-sidebar-btn"),
  };
  return cachedDom;
}

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function getPanoById(id: string | null): PanoItem | null {
  if (!id) return null;
  return state.panos.find((p) => p.id === id) || null;
}
