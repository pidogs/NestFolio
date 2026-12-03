(function (global) {
  "use strict";

  const ZV = (global.NestFolio = global.NestFolio || {});

  function formatCurrency(val) {
    if (val == null || isNaN(val)) return null;
    return "$" + Number(val).toLocaleString("en-US");
  }

  function getInitials(name) {
    if (!name) return "";
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("");
  }

  function renderPropertyMetadata() {
    const el = ZV.getDom();
    const p = ZV.state.property;

    el.headerAddress.textContent = p.address;
    document.title = `NestFolio ${p.address}`;

    if (p.agentName) {
      el.agentName.textContent = p.agentName;
      el.agentAvatar.textContent = getInitials(p.agentName);
      el.agentOverlay.classList.remove("hidden");
    } else {
      el.agentOverlay.classList.add("hidden");
    }

    if (p.sqft) {
      el.sidebarSqft.innerHTML = `Total internal size: <strong>~${Number(p.sqft).toLocaleString("en-US")} sqft</strong>`;
    } else {
      el.sidebarSqft.textContent = "";
    }

    const parts = [];
    if (p.price != null) parts.push(`<strong>${formatCurrency(p.price)}</strong>`);
    if (p.bedrooms != null) parts.push(`<strong>${p.bedrooms}</strong> Bedroom${p.bedrooms === 1 ? "" : "s"}`);
    if (p.bathrooms != null) parts.push(`<strong>${p.bathrooms}</strong> Bath${p.bathrooms === 1 ? "" : "s"}`);
    el.sidebarPriceBeds.innerHTML = parts.join(", ");

    // Populate floor plan sidebar footer with listing agent & broker
    const listerParts = [];
    if (p.agentName) listerParts.push(`Listed by <strong>${ZV.escapeHtml(p.agentName)}</strong>`);
    if (p.brokerName) listerParts.push(ZV.escapeHtml(p.brokerName));
    if (listerParts.length) {
      el.sidebarLister.innerHTML = listerParts.join(" &middot; ");
      el.sidebarLister.classList.remove("hidden");
    } else {
      el.sidebarLister.textContent = "";
      el.sidebarLister.classList.add("hidden");
    }
  }

  function buildFilmstrip() {
    const el = ZV.getDom();
    const state = ZV.state;
    el.filmstrip.innerHTML = "";

    state.photos.forEach((photo, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "filmstrip-item";
      btn.dataset.index = String(idx);
      btn.title = photo.roomTitle ? `Photo ${idx + 1} ${photo.roomTitle}` : `Photo ${idx + 1}`;

      const img = document.createElement("img");
      img.src = photo.thumbUrl;
      img.alt = `Thumbnail ${idx + 1}`;
      img.loading = "lazy";
      btn.appendChild(img);

      if (photo.loc) {
        const pip = document.createElement("span");
        pip.className = "mapped-pip";
        pip.title = "Mapped on floor plan";
        btn.appendChild(pip);
      }

      const num = document.createElement("span");
      num.className = "thumb-num";
      num.textContent = String(idx + 1);
      btn.appendChild(num);

      btn.addEventListener("click", () => selectPhoto(idx));
      el.filmstrip.appendChild(btn);
    });
  }

  function selectPhoto(index) {
    const state = ZV.state;
    const count = state.photos.length;
    if (!count) return;

    state.currentPhotoIndex = ((index % count) + count) % count;
    const photo = state.photos[state.currentPhotoIndex];

    // Switch floor automatically if this photo is on another floor
    if (photo.loc && photo.loc.floorId && photo.loc.floorId !== state.currentFloorId) {
      state.currentFloorId = photo.loc.floorId;
      ZV.floorplan.renderFloorTabs();
      ZV.floorplan.loadFloorImage(state.currentFloorId);
    }

    renderCurrentPhoto();
  }

  const MIN_PHOTO_ZOOM = 1;
  const MAX_PHOTO_ZOOM = 5;
  const PHOTO_WHEEL_FACTOR = 1.18;

  function clampPhotoPan() {
    const el = ZV.getDom();
    const state = ZV.state;
    const zoom = state.photoZoom;

    if (zoom <= MIN_PHOTO_ZOOM) {
      state.photoPanX = 0;
      state.photoPanY = 0;
      return;
    }

    const stageW = el.photoStage.clientWidth || 0;
    const stageH = el.photoStage.clientHeight || 0;
    const baseW = el.mainPhoto.offsetWidth || 0;
    const baseH = el.mainPhoto.offsetHeight || 0;

    const maxPanX = Math.max(0, (baseW * zoom - stageW) / 2);
    const maxPanY = Math.max(0, (baseH * zoom - stageH) / 2);

    state.photoPanX = Math.max(-maxPanX, Math.min(maxPanX, state.photoPanX));
    state.photoPanY = Math.max(-maxPanY, Math.min(maxPanY, state.photoPanY));
  }

  function applyPhotoTransform() {
    const el = ZV.getDom();
    const state = ZV.state;
    clampPhotoPan();

    const isZoomed = state.photoZoom > MIN_PHOTO_ZOOM;
    el.mainPhoto.style.transform = isZoomed
      ? `translate(${state.photoPanX.toFixed(2)}px, ${state.photoPanY.toFixed(2)}px) scale(${state.photoZoom.toFixed(4)})`
      : "";
    el.photoStage.classList.toggle("zoomed", isZoomed);

    if (el.photoZoomReset) {
      el.photoZoomReset.classList.toggle("hidden", !isZoomed);
      if (isZoomed) {
        el.photoZoomReset.textContent = `${Math.round(state.photoZoom * 100)}% · Reset`;
      }
    }
  }

  function resetPhotoZoom() {
    const state = ZV.state;
    state.photoZoom = MIN_PHOTO_ZOOM;
    state.photoPanX = 0;
    state.photoPanY = 0;
    applyPhotoTransform();
  }

  function zoomPhotoAt(targetZoom, clientX, clientY) {
    const el = ZV.getDom();
    const state = ZV.state;
    const oldZoom = state.photoZoom;
    let nextZoom = Math.max(MIN_PHOTO_ZOOM, Math.min(MAX_PHOTO_ZOOM, targetZoom));
    if (nextZoom < 1.03) nextZoom = MIN_PHOTO_ZOOM;

    if (nextZoom === MIN_PHOTO_ZOOM) {
      resetPhotoZoom();
      return;
    }

    if (typeof clientX === "number" && typeof clientY === "number") {
      const rect = el.photoStage.getBoundingClientRect();
      const mx = clientX - (rect.left + rect.width / 2);
      const my = clientY - (rect.top + rect.height / 2);
      const ratio = nextZoom / oldZoom;
      state.photoPanX = mx - (mx - state.photoPanX) * ratio;
      state.photoPanY = my - (my - state.photoPanY) * ratio;
    }

    state.photoZoom = nextZoom;
    applyPhotoTransform();
  }

  function renderCurrentPhoto() {
    const el = ZV.getDom();
    const state = ZV.state;
    const photo = state.photos[state.currentPhotoIndex];
    if (!photo) return;

    resetPhotoZoom();

    el.mainPhoto.onerror = () => {
      if (photo.fallbackUrl && el.mainPhoto.src !== photo.fallbackUrl) {
        el.mainPhoto.src = photo.fallbackUrl;
      }
    };
    el.mainPhoto.src = photo.url;
    el.mainPhoto.alt = photo.roomTitle
      ? `${photo.roomTitle} (Photo ${state.currentPhotoIndex + 1} of ${state.photos.length})`
      : `Property photo ${state.currentPhotoIndex + 1} of ${state.photos.length}`;

    el.photoCounter.textContent = `${state.currentPhotoIndex + 1} of ${state.photos.length}`;

    if (photo.roomTitle) {
      el.photoRoomName.textContent = photo.roomTitle;
      el.photoRoomName.classList.remove("hidden");
      el.photoCounterSep.classList.remove("hidden");
    } else {
      el.photoRoomName.textContent = "";
      el.photoRoomName.classList.add("hidden");
      el.photoCounterSep.classList.add("hidden");
    }

    const isMappedOnCurrentFloor = Boolean(photo.loc && photo.loc.floorId === state.currentFloorId);
    el.unmappedNotice.classList.toggle("hidden", isMappedOnCurrentFloor || state.mode === "floorplan");

    const items = el.filmstrip.querySelectorAll(".filmstrip-item");
    items.forEach((item, idx) => {
      const active = idx === state.currentPhotoIndex;
      item.classList.toggle("active", active);
      if (active && state.filmstripOpen) {
        item.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    });

    if (state.mode === "floorplan" && photo.loc) {
      el.fpPreviewImg.src = photo.thumbUrl || photo.url;
      el.fpPreviewTitle.textContent = photo.roomTitle
        ? `${photo.roomTitle} (#${state.currentPhotoIndex + 1})`
        : `Photo ${state.currentPhotoIndex + 1} of ${state.photos.length}`;
      el.fpPreviewCard.classList.remove("hidden");
    } else {
      el.fpPreviewCard.classList.add("hidden");
    }

    ZV.floorplan.renderOverlay();
  }

  function bindEvents() {
    const el = ZV.getDom();
    const state = ZV.state;

    el.prevPhotoBtn.addEventListener("click", () => selectPhoto(state.currentPhotoIndex - 1));
    el.nextPhotoBtn.addEventListener("click", () => selectPhoto(state.currentPhotoIndex + 1));

    el.fullscreenBtn.addEventListener("click", () => {
      if (!document.fullscreenElement) {
        el.photoPane.requestFullscreen && el.photoPane.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen && document.exitFullscreen().catch(() => {});
      }
    });

    el.filmstripToggleBtn.addEventListener("click", () => {
      state.filmstripOpen = !state.filmstripOpen;
      el.filmstrip.classList.toggle("hidden", !state.filmstripOpen);
      el.filmstripToggleBtn.classList.toggle("active", state.filmstripOpen);
      if (state.filmstripOpen) {
        const activeItem = el.filmstrip.querySelector(".filmstrip-item.active");
        if (activeItem) {
          activeItem.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
        }
      }
      requestAnimationFrame(applyPhotoTransform);
    });

    // ===== Photo Zoom (scroll / double-click) & Pan (drag when zoomed) =====
    let isPanning = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let panStartX = 0;
    let panStartY = 0;

    if (el.photoZoomReset) {
      el.photoZoomReset.addEventListener("click", (e) => {
        e.stopPropagation();
        resetPhotoZoom();
      });
    }

    el.photoStage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? PHOTO_WHEEL_FACTOR : 1 / PHOTO_WHEEL_FACTOR;
        zoomPhotoAt(state.photoZoom * factor, e.clientX, e.clientY);
      },
      { passive: false }
    );

    el.photoStage.addEventListener("dblclick", (e) => {
      if (e.target && e.target.closest("button, .agent-overlay, .photo-counter")) return;
      if (state.photoZoom > MIN_PHOTO_ZOOM) {
        resetPhotoZoom();
      } else {
        zoomPhotoAt(2.5, e.clientX, e.clientY);
      }
    });

    el.photoStage.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || state.photoZoom <= MIN_PHOTO_ZOOM) return;
      if (e.target && e.target.closest("button, .agent-overlay, .photo-counter")) return;
      isPanning = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      panStartX = state.photoPanX;
      panStartY = state.photoPanY;
      el.photoStage.classList.add("dragging");
      el.photoStage.setPointerCapture(e.pointerId);
    });

    el.photoStage.addEventListener("pointermove", (e) => {
      if (!isPanning) return;
      state.photoPanX = panStartX + (e.clientX - dragStartX);
      state.photoPanY = panStartY + (e.clientY - dragStartY);
      applyPhotoTransform();
    });

    function endPan(e) {
      if (!isPanning) return;
      isPanning = false;
      el.photoStage.classList.remove("dragging");
      if (e && el.photoStage.hasPointerCapture(e.pointerId)) {
        el.photoStage.releasePointerCapture(e.pointerId);
      }
    }

    el.photoStage.addEventListener("pointerup", endPan);
    el.photoStage.addEventListener("pointercancel", endPan);

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => applyPhotoTransform());
      ro.observe(el.photoStage);
    } else {
      window.addEventListener("resize", applyPhotoTransform);
    }
  }

  ZV.photoViewer = {
    renderPropertyMetadata,
    buildFilmstrip,
    selectPhoto,
    renderCurrentPhoto,
    resetPhotoZoom,
    bindEvents,
  };
})(window);
