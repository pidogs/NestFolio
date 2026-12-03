(function (global) {
  "use strict";

  const ZV = (global.NestFolio = global.NestFolio || {});

  ZV.state = {
    property: null,
    photos: [],
    floors: [],
    panos: [],
    currentPhotoIndex: 0,
    currentFloorId: null,
    currentPanoId: null,
    panoYaw: 0,
    panoPitch: 0,
    panoPerspective: 420,
    mode: "photos", // "photos" | "floorplan" | "3d"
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

  ZV.getDom = function getDom() {
    if (ZV.dom) return ZV.dom;
    ZV.dom = {
      uploadScreen: document.getElementById("upload-screen"),
      dropZone: document.getElementById("drop-zone"),
      fileInput: document.getElementById("file-input"),
      reloadFileInput: document.getElementById("reload-file-input"),
      togglePasteBtn: document.getElementById("toggle-paste-btn"),
      pasteContainer: document.getElementById("paste-container"),
      pasteInput: document.getElementById("paste-input"),
      loadPasteBtn: document.getElementById("load-paste-btn"),
      uploadError: document.getElementById("upload-error"),

      viewerApp: document.getElementById("viewer-app"),
      headerAddress: document.getElementById("header-address"),
      tabPhotos: document.getElementById("tab-photos"),
      tabFloorplan: document.getElementById("tab-floorplan"),
      tab3d: document.getElementById("tab-3d"),
      loadNewBtn: document.getElementById("load-new-btn"),

      mainContent: document.getElementById("main-content"),
      photoPane: document.getElementById("photo-pane"),
      photoStage: document.getElementById("photo-stage"),
      photoZoomReset: document.getElementById("photo-zoom-reset"),
      panoPane: document.getElementById("pano-pane"),
      panoViewport: document.getElementById("pano-viewport"),
      panoCanvas: document.getElementById("pano-canvas"),
      panoWorld: document.getElementById("pano-world"),
      panoArrowsLayer: document.getElementById("pano-arrows-layer"),
      panoRoomPill: document.getElementById("pano-room-pill"),
      panoLoadingPill: document.getElementById("pano-loading-pill"),
      panoFullscreenBtn: document.getElementById("pano-fullscreen-btn"),
      panoStepChips: document.getElementById("pano-step-chips"),
      splitDivider: document.getElementById("split-divider"),
      agentOverlay: document.getElementById("agent-overlay"),
      agentAvatar: document.getElementById("agent-avatar"),
      agentName: document.getElementById("agent-name"),
      mainPhoto: document.getElementById("main-photo"),
      prevPhotoBtn: document.getElementById("prev-photo-btn"),
      nextPhotoBtn: document.getElementById("next-photo-btn"),
      fullscreenBtn: document.getElementById("fullscreen-btn"),
      photoRoomName: document.getElementById("photo-room-name"),
      photoCounterSep: document.getElementById("photo-counter-sep"),
      photoCounter: document.getElementById("photo-counter"),
      filmstripToggleBtn: document.getElementById("filmstrip-toggle-btn"),
      filmstrip: document.getElementById("filmstrip"),

      sidebarPane: document.getElementById("sidebar-pane"),
      sidebarSqft: document.getElementById("sidebar-sqft"),
      sidebarPriceBeds: document.getElementById("sidebar-price-beds"),
      sidebarInstruction: document.getElementById("sidebar-instruction"),
      floorSelector: document.getElementById("floor-selector"),
      resetZoomBtn: document.getElementById("reset-zoom-btn"),
      expandFloorplanBtn: document.getElementById("expand-floorplan-btn"),
      floorplanViewport: document.getElementById("floorplan-viewport"),
      floorplanCanvas: document.getElementById("floorplan-canvas"),
      floorplanStage: document.getElementById("floorplan-stage"),
      floorplanImg: document.getElementById("floorplan-img"),
      floorplanOverlay: document.getElementById("floorplan-overlay"),
      pinTooltip: document.getElementById("pin-tooltip"),
      unmappedNotice: document.getElementById("unmapped-notice"),
      zoomOutBtn: document.getElementById("zoom-out-btn"),
      zoomInBtn: document.getElementById("zoom-in-btn"),
      zoomSlider: document.getElementById("zoom-slider"),

      fpPreviewCard: document.getElementById("fp-preview-card"),
      fpPreviewImg: document.getElementById("fp-preview-img"),
      fpPreviewTitle: document.getElementById("fp-preview-title"),
      fpPreviewOpenBtn: document.getElementById("fp-preview-open-btn"),

      sidebarLister: document.getElementById("sidebar-lister"),
      toggleSidebarBtn: document.getElementById("toggle-sidebar-btn"),
    };
    return ZV.dom;
  };

  ZV.escapeHtml = function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  };
})(window);
