(function (global) {
  "use strict";

  const ZV = (global.NestFolio = global.NestFolio || {});

  function showError(msg) {
    const el = ZV.getDom();
    el.uploadError.textContent = msg;
    el.uploadError.classList.remove("hidden");
  }

  function clearError() {
    const el = ZV.getDom();
    el.uploadError.textContent = "";
    el.uploadError.classList.add("hidden");
  }

  function setMode(mode) {
    const el = ZV.getDom();
    const state = ZV.state;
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
        ZV.panoViewer.loadPano(startId);
      } else {
        ZV.floorplan.renderOverlay();
        requestAnimationFrame(() => ZV.panoViewer.resizeCanvas());
      }
    } else {
      el.sidebarInstruction.textContent =
        mode === "floorplan" && state.panos && state.panos.length
          ? "Tap a green square for photos or a blue circle for 3D"
          : "Jump to a photo by tapping on a green square";
      ZV.photoViewer.renderCurrentPhoto();
    }

    requestAnimationFrame(() => ZV.floorplan.fitStageToViewport());
  }

  ZV.setMode = setMode;

  function initViewer(data) {
    const el = ZV.getDom();
    const state = ZV.state;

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

    ZV.photoViewer.renderPropertyMetadata();
    ZV.floorplan.renderFloorTabs();
    ZV.photoViewer.buildFilmstrip();

    el.uploadScreen.classList.add("hidden");
    el.viewerApp.classList.remove("hidden");

    const activePhoto = state.photos[state.currentPhotoIndex];
    if (activePhoto && activePhoto.floorId) {
      state.currentFloorId = activePhoto.floorId;
    }

    setMode("photos");
    ZV.floorplan.loadFloorImage(state.currentFloorId);
    ZV.photoViewer.renderCurrentPhoto();
  }

  function loadRawText(rawText) {
    clearError();
    try {
      const payload = ZV.parser.extractImxPayload(rawText);
      const data = ZV.parser.normalizeImxData(payload);
      initViewer(data);
    } catch (err) {
      showError(err.message || "Failed to load file.");
      if (!ZV.getDom().viewerApp.classList.contains("hidden")) {
        alert("Error loading file: " + (err.message || err));
      }
    }
  }

  function handleFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => loadRawText(String(e.target.result || ""));
    reader.onerror = () => showError("Could not read the selected file.");
    reader.readAsText(file);
  }

  function bindUploadAndShellEvents() {
    const el = ZV.getDom();
    const state = ZV.state;

    el.dropZone.addEventListener("click", () => el.fileInput.click());
    el.dropZone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        el.fileInput.click();
      }
    });

    el.dropZone.addEventListener("dragover", (e) => {
      e.preventDefault();
      el.dropZone.classList.add("drag-over");
    });

    el.dropZone.addEventListener("dragleave", () => {
      el.dropZone.classList.remove("drag-over");
    });

    el.dropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      el.dropZone.classList.remove("drag-over");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleFile(file);
    });

    el.fileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleFile(file);
      e.target.value = "";
    });

    el.reloadFileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleFile(file);
      e.target.value = "";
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
      if (!state.sidebarCollapsed) {
        requestAnimationFrame(() => ZV.floorplan.fitStageToViewport());
      }
    });

    bindSplitDivider();

    document.addEventListener("keydown", (e) => {
      if (el.viewerApp.classList.contains("hidden")) return;
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;

      if (state.mode === "3d") {
        if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
          e.preventDefault();
          state.panoYaw -= 15;
          ZV.panoViewer.updateCameraTransform();
        } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
          e.preventDefault();
          state.panoYaw += 15;
          ZV.panoViewer.updateCameraTransform();
        } else if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
          e.preventDefault();
          ZV.panoViewer.stepTowardForwardArrow();
        }
        return;
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        ZV.photoViewer.selectPhoto(state.currentPhotoIndex - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        ZV.photoViewer.selectPhoto(state.currentPhotoIndex + 1);
      } else if (e.key === "+" || e.key === "=") {
        ZV.floorplan.setZoom(state.zoom + 0.2);
      } else if (e.key === "-") {
        ZV.floorplan.setZoom(state.zoom - 0.2);
      } else if (e.key === "0") {
        ZV.floorplan.resetZoomAndPan();
      }
    });
  }

  function bindSplitDivider() {
    const el = ZV.getDom();
    const divider = el.splitDivider;
    if (!divider) return;

    const MIN_SIDEBAR_PX = 280;
    const MIN_PHOTO_PX = 320;
    const MAX_SIDEBAR_RATIO = 0.65;
    let resizing = false;

    function applySidebarWidth(desiredPx) {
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

    divider.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      resizing = true;
      divider.classList.add("dragging");
      document.body.classList.add("resizing-split");
      divider.setPointerCapture(e.pointerId);
    });

    divider.addEventListener("pointermove", (e) => {
      if (!resizing) return;
      const rect = el.mainContent.getBoundingClientRect();
      const desiredSidebarW = rect.right - e.clientX;
      applySidebarWidth(desiredSidebarW);
    });

    function stopResize(e) {
      if (!resizing) return;
      resizing = false;
      divider.classList.remove("dragging");
      document.body.classList.remove("resizing-split");
      if (e && divider.hasPointerCapture(e.pointerId)) {
        divider.releasePointerCapture(e.pointerId);
      }
      ZV.floorplan.fitStageToViewport();
    }

    divider.addEventListener("pointerup", stopResize);
    divider.addEventListener("pointercancel", stopResize);

    // Double-click resets to the default 38% split
    divider.addEventListener("dblclick", () => {
      el.sidebarPane.style.flex = "";
      requestAnimationFrame(() => ZV.floorplan.fitStageToViewport());
    });

    // Accessible keyboard resizing when divider is focused
    divider.addEventListener("keydown", (e) => {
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

  document.addEventListener("DOMContentLoaded", () => {
    bindUploadAndShellEvents();
    ZV.photoViewer.bindEvents();
    ZV.panoViewer.bindEvents();
    ZV.floorplan.bindEvents();
  });
})(window);
