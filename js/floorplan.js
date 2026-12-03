(function (global) {
  "use strict";

  const ZV = (global.NestFolio = global.NestFolio || {});
  const SVG_NS = "http://www.w3.org/2000/svg";

  function renderFloorTabs() {
    const el = ZV.getDom();
    const state = ZV.state;
    el.floorSelector.innerHTML = "";
    const multi = state.floors.length > 1;

    state.floors.forEach((floor) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "floor-pill" + (multi ? " multi" : "") + (floor.id === state.currentFloorId ? " active" : "");
      btn.textContent = floor.name;
      btn.addEventListener("click", () => {
        if (state.currentFloorId !== floor.id) {
          state.currentFloorId = floor.id;
          renderFloorTabs();
          loadFloorImage(floor.id);
        }
      });
      el.floorSelector.appendChild(btn);
    });
  }

  /**
   * Explicitly sizes .floorplan-stage to the largest rectangle matching state.floorAspect
   * inside .floorplan-viewport. This ensures SVGs without intrinsic pixel width/height
   * never collapse to 0x0 and keeps the SVG pin/FOV overlay pixel-aligned with the floor plan.
   */
  function fitStageToViewport() {
    const el = ZV.getDom();
    const state = ZV.state;
    const vw = el.floorplanViewport.clientWidth;
    const vh = el.floorplanViewport.clientHeight;
    if (!vw || !vh) return;

    const pad = 0.92;
    const availW = vw * pad;
    const availH = vh * pad;
    const aspect = state.floorAspect || 4 / 3;

    let fitW = availW;
    let fitH = fitW / aspect;
    if (fitH > availH) {
      fitH = availH;
      fitW = fitH * aspect;
    }

    el.floorplanStage.style.width = `${Math.round(fitW)}px`;
    el.floorplanStage.style.height = `${Math.round(fitH)}px`;
  }

  function loadFloorImage(floorId) {
    const el = ZV.getDom();
    const state = ZV.state;
    const floor = state.floors.find((f) => f.id === floorId) || state.floors[0];
    if (!floor) {
      el.floorplanImg.src = "";
      el.floorplanOverlay.innerHTML = "";
      return;
    }

    state.floorAspect = floor.aspect || 4 / 3;
    resetZoomAndPan();
    fitStageToViewport();

    let triedFallback = false;
    el.floorplanImg.onload = () => {
      if (el.floorplanImg.naturalWidth > 0 && el.floorplanImg.naturalHeight > 0) {
        state.floorAspect = el.floorplanImg.naturalWidth / el.floorplanImg.naturalHeight;
      }
      fitStageToViewport();
      renderOverlay();
    };
    el.floorplanImg.onerror = () => {
      if (!triedFallback && floor.fallbackSrc && floor.fallbackSrc !== floor.primarySrc) {
        triedFallback = true;
        el.floorplanImg.src = floor.fallbackSrc;
      }
    };
    el.floorplanImg.src = floor.primarySrc || floor.fallbackSrc || "";
    renderOverlay();
  }

  /**
   * Computes an SVG wedge path for a camera's field of view.
   * Convention (verified against Zillow IMX):
   * - viewAngle = 0° points straight UP (North, -Y)
   * - viewAngle increases CLOCKWISE (90° = Right/+X, 180° = Down/+Y, 270° = Left/-X)
   */
  function buildFovWedgePath(cx, cy, radius, viewAngleDeg, fovDeg) {
    const clampedFov = Math.max(15, Math.min(140, fovDeg || 75));
    const half = clampedFov / 2;
    const startRad = ((viewAngleDeg - half) * Math.PI) / 180;
    const endRad = ((viewAngleDeg + half) * Math.PI) / 180;

    const x1 = cx + radius * Math.sin(startRad);
    const y1 = cy - radius * Math.cos(startRad);
    const x2 = cx + radius * Math.sin(endRad);
    const y2 = cy - radius * Math.cos(endRad);

    const largeArc = clampedFov > 180 ? 1 : 0;
    return `M ${cx.toFixed(2)} ${cy.toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
  }

  function buildFovSidesPath(cx, cy, radius, viewAngleDeg, fovDeg) {
    const clampedFov = Math.max(15, Math.min(140, fovDeg || 75));
    const half = clampedFov / 2;
    const startRad = ((viewAngleDeg - half) * Math.PI) / 180;
    const endRad = ((viewAngleDeg + half) * Math.PI) / 180;

    const x1 = cx + radius * Math.sin(startRad);
    const y1 = cy - radius * Math.cos(startRad);
    const x2 = cx + radius * Math.sin(endRad);
    const y2 = cy - radius * Math.cos(endRad);

    return `M ${x1.toFixed(2)} ${y1.toFixed(2)} L ${cx.toFixed(2)} ${cy.toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  }

  function updateHoverCone() {
    const el = ZV.getDom();
    const state = ZV.state;
    const svg = el.floorplanOverlay;
    const baseOpacity = state.mode === "3d" ? "0.35" : "0.55";
    const cones = svg.querySelectorAll(".fov-cone-inactive");
    cones.forEach((cone) => {
      const idx = Number(cone.dataset.photoIndex);
      const isHovered = state.hoveredPhotoIndex != null && idx === state.hoveredPhotoIndex;
      cone.setAttribute("opacity", isHovered ? "1" : baseOpacity);
    });
  }

  function activatePhotoPin(photoIndex) {
    hidePinTooltip();
    ZV.state.hoveredPhotoIndex = null;
    ZV.state.currentPhotoIndex = photoIndex;
    if (ZV.state.mode !== "photos") {
      ZV.setMode("photos");
    } else {
      ZV.photoViewer.selectPhoto(photoIndex);
    }
  }

  function activatePanoPin(panoId) {
    hidePinTooltip();
    ZV.state.hoveredPhotoIndex = null;
    if (ZV.state.mode !== "3d") {
      ZV.state.currentPanoId = panoId;
      ZV.setMode("3d");
    }
    ZV.panoViewer.loadPano(panoId);
  }

  function updatePanoViewCone() {
    const el = ZV.getDom();
    const state = ZV.state;
    if (state.mode !== "3d") return;

    const svg = el.floorplanOverlay;
    const cone = svg.querySelector("#pano-active-cone");
    const sides = svg.querySelector("#pano-active-sides");
    if (!cone || !sides) return;

    const pano = ZV.panoViewer.getPanoById(state.currentPanoId);
    if (!pano || !pano.position || pano.horizontalAngle == null) return;

    const aspect = state.floorAspect || 4 / 3;
    const H = 1000;
    const W = Math.round(H * aspect);
    const minDim = Math.min(W, H);
    const coneRadius = minDim * 0.21;

    const cx = (pano.position.x / 100) * W;
    const cy = (pano.position.y / 100) * H;
    const viewAngle = ((360 - pano.horizontalAngle + state.panoYaw) % 360 + 360) % 360;

    cone.setAttribute("d", buildFovWedgePath(cx, cy, coneRadius, viewAngle, 80));
    sides.setAttribute("d", buildFovSidesPath(cx, cy, coneRadius, viewAngle, 80));
  }

  function createPanoPinElement(pano, W, H, dotRadius, strokeW, isActive) {
    const el = ZV.getDom();
    const cx = (pano.position.x / 100) * W;
    const cy = (pano.position.y / 100) * H;

    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "pin-group pin-group-3d" + (isActive ? " active" : ""));
    g.setAttribute("role", "button");
    g.setAttribute("tabindex", "0");
    g.setAttribute("aria-label", `3D view: ${pano.title}`);

    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("class", "pin-rect");
    circle.setAttribute("cx", String(cx));
    circle.setAttribute("cy", String(cy));
    circle.setAttribute("r", String(isActive ? dotRadius * 1.15 : dotRadius));
    circle.setAttribute("fill", isActive ? "#ef4444" : "#006aff");
    circle.setAttribute("stroke", "#ffffff");
    circle.setAttribute("stroke-width", String(strokeW));
    circle.setAttribute("filter", "url(#pin-shadow)");
    g.appendChild(circle);

    g.addEventListener("pointerdown", (e) => e.stopPropagation());
    g.addEventListener("click", (e) => {
      e.stopPropagation();
      activatePanoPin(pano.id);
    });
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activatePanoPin(pano.id);
      }
    });
    g.addEventListener("pointerenter", (e) => {
      el.pinTooltip.textContent = pano.title ? `3D · ${pano.title}` : "3D View";
      el.pinTooltip.classList.remove("hidden");
      positionTooltip(e);
    });
    g.addEventListener("pointermove", positionTooltip);
    g.addEventListener("pointerleave", hidePinTooltip);

    return g;
  }

  function createPhotoPinElement(photo, W, H, pinSize, pinRadius, strokeW, isActive) {
    const state = ZV.state;
    const cx = (photo.loc.position.x / 100) * W;
    const cy = (photo.loc.position.y / 100) * H;

    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "pin-group" + (isActive ? " active" : ""));
    g.setAttribute("role", "button");
    g.setAttribute("tabindex", "0");
    g.setAttribute(
      "aria-label",
      photo.roomTitle ? `Photo ${photo.index + 1}: ${photo.roomTitle}` : `Photo ${photo.index + 1}`
    );

    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("class", "pin-rect");
    rect.setAttribute("x", String(cx - pinSize / 2));
    rect.setAttribute("y", String(cy - pinSize / 2));
    rect.setAttribute("width", String(pinSize));
    rect.setAttribute("height", String(pinSize));
    rect.setAttribute("rx", String(pinRadius));
    rect.setAttribute("ry", String(pinRadius));
    rect.setAttribute("fill", isActive ? "#d45b3e" : "#588b63");
    rect.setAttribute("stroke", "#fffcf7");
    rect.setAttribute("stroke-width", String(strokeW));
    rect.setAttribute("filter", "url(#pin-shadow)");
    g.appendChild(rect);

    g.addEventListener("pointerdown", (e) => e.stopPropagation());
    g.addEventListener("click", (e) => {
      e.stopPropagation();
      activatePhotoPin(photo.index);
    });
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activatePhotoPin(photo.index);
      }
    });
    g.addEventListener("pointerenter", (e) => {
      state.hoveredPhotoIndex = photo.index;
      showPinTooltip(photo, e);
      updateHoverCone();
    });
    g.addEventListener("pointermove", positionTooltip);
    g.addEventListener("pointerleave", () => {
      if (state.hoveredPhotoIndex === photo.index) {
        state.hoveredPhotoIndex = null;
        hidePinTooltip();
        updateHoverCone();
      }
    });

    return g;
  }

  function renderOverlay() {
    const el = ZV.getDom();
    const state = ZV.state;
    const svg = el.floorplanOverlay;
    svg.innerHTML = "";

    const aspect = state.floorAspect || 4 / 3;
    const H = 1000;
    const W = Math.round(H * aspect);
    const minDim = Math.min(W, H);

    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

    const is3dMode = state.mode === "3d";
    const isFloorplanMode = state.mode === "floorplan";
    const showPhotos = !is3dMode;
    const showPanos = is3dMode || isFloorplanMode;

    const activePhoto = state.photos[state.currentPhotoIndex];
    const activePano = ZV.panoViewer.getPanoById(state.currentPanoId);

    const isPhotoMappedOnFloor = Boolean(
      activePhoto && activePhoto.loc && activePhoto.loc.floorId === state.currentFloorId
    );
    const isPanoMappedOnFloor = Boolean(
      activePano && activePano.position && activePano.floorId === state.currentFloorId
    );

    if (is3dMode) {
      el.unmappedNotice.textContent = "Current 3D view is outside this floor plan";
      el.unmappedNotice.classList.toggle("hidden", isPanoMappedOnFloor);
    } else if (state.mode === "photos") {
      el.unmappedNotice.textContent = "Current photo is not mapped on this floor plan";
      el.unmappedNotice.classList.toggle("hidden", isPhotoMappedOnFloor);
    } else {
      el.unmappedNotice.classList.add("hidden");
    }

    const floorPhotos = showPhotos
      ? state.photos.filter(
          (p) => p.loc && p.loc.floorId === state.currentFloorId && p.loc.position
        )
      : [];
    const floorPanos = showPanos
      ? (state.panos || []).filter(
          (p) => p.floorId === state.currentFloorId && p.position
        )
      : [];
    if (!floorPhotos.length && !floorPanos.length) return;

    const defs = document.createElementNS(SVG_NS, "defs");

    const activePhotoGrad = document.createElementNS(SVG_NS, "radialGradient");
    activePhotoGrad.setAttribute("id", "fov-grad-active");
    activePhotoGrad.setAttribute("gradientUnits", "userSpaceOnUse");
    [
      { offset: "0%", color: "#c4623c", opacity: "0.34" },
      { offset: "55%", color: "#d47a55", opacity: "0.18" },
      { offset: "100%", color: "#e8a586", opacity: "0.04" },
    ].forEach((s) => {
      const stop = document.createElementNS(SVG_NS, "stop");
      stop.setAttribute("offset", s.offset);
      stop.setAttribute("stop-color", s.color);
      stop.setAttribute("stop-opacity", s.opacity);
      activePhotoGrad.appendChild(stop);
    });

    const activePanoGrad = document.createElementNS(SVG_NS, "radialGradient");
    activePanoGrad.setAttribute("id", "fov-grad-pano");
    activePanoGrad.setAttribute("gradientUnits", "userSpaceOnUse");
    [
      { offset: "0%", color: "#006aff", opacity: "0.34" },
      { offset: "55%", color: "#3b82f6", opacity: "0.18" },
      { offset: "100%", color: "#93c5fd", opacity: "0.04" },
    ].forEach((s) => {
      const stop = document.createElementNS(SVG_NS, "stop");
      stop.setAttribute("offset", s.offset);
      stop.setAttribute("stop-color", s.color);
      stop.setAttribute("stop-opacity", s.opacity);
      activePanoGrad.appendChild(stop);
    });

    const filter = document.createElementNS(SVG_NS, "filter");
    filter.setAttribute("id", "pin-shadow");
    filter.setAttribute("x", "-40%");
    filter.setAttribute("y", "-40%");
    filter.setAttribute("width", "180%");
    filter.setAttribute("height", "180%");
    const feDrop = document.createElementNS(SVG_NS, "feDropShadow");
    feDrop.setAttribute("dx", "0");
    feDrop.setAttribute("dy", String((minDim * 0.004).toFixed(2)));
    feDrop.setAttribute("stdDeviation", String((minDim * 0.006).toFixed(2)));
    feDrop.setAttribute("flood-color", "#000000");
    feDrop.setAttribute("flood-opacity", "0.45");
    filter.appendChild(feDrop);

    defs.appendChild(activePhotoGrad);
    defs.appendChild(activePanoGrad);
    defs.appendChild(filter);

    const activeConeRadius = minDim * 0.21;
    const inactiveConeRadius = minDim * 0.16;
    const pinSize = minDim * 0.036;
    const pinRadius = pinSize * 0.22;
    const photoStrokeW = Math.max(1.2, pinSize * 0.14);
    const dotRadius = minDim * 0.02;
    const panoStrokeW = Math.max(1.2, dotRadius * 0.25);

    // Layer 1: Always-visible viewing cones for inactive static photo pins
    const inactiveConesLayer = document.createElementNS(SVG_NS, "g");
    inactiveConesLayer.setAttribute("id", "inactive-fov-layer");
    const baseInactiveOpacity = is3dMode ? "0.35" : "0.55";

    for (const photo of floorPhotos) {
      if (!is3dMode && photo.index === state.currentPhotoIndex) continue;

      const cx = (photo.loc.position.x / 100) * W;
      const cy = (photo.loc.position.y / 100) * H;
      const gradId = `fov-grad-pin-${photo.index}`;

      const grad = document.createElementNS(SVG_NS, "radialGradient");
      grad.setAttribute("id", gradId);
      grad.setAttribute("gradientUnits", "userSpaceOnUse");
      grad.setAttribute("cx", String(cx));
      grad.setAttribute("cy", String(cy));
      grad.setAttribute("r", String(inactiveConeRadius));

      [
        { offset: "0%", color: "#6ba377", opacity: "0.48" },
        { offset: "65%", color: "#588b63", opacity: "0.20" },
        { offset: "100%", color: "#588b63", opacity: "0.02" },
      ].forEach((s) => {
        const stop = document.createElementNS(SVG_NS, "stop");
        stop.setAttribute("offset", s.offset);
        stop.setAttribute("stop-color", s.color);
        stop.setAttribute("stop-opacity", s.opacity);
        grad.appendChild(stop);
      });
      defs.appendChild(grad);

      const conePath = document.createElementNS(SVG_NS, "path");
      conePath.setAttribute("class", "fov-cone fov-cone-inactive");
      conePath.dataset.photoIndex = String(photo.index);
      conePath.setAttribute(
        "d",
        buildFovWedgePath(cx, cy, inactiveConeRadius, photo.loc.viewAngle, photo.loc.horizontalFov)
      );
      conePath.setAttribute("fill", `url(#${gradId})`);
      conePath.setAttribute("opacity", baseInactiveOpacity);
      inactiveConesLayer.appendChild(conePath);
    }

    svg.appendChild(defs);
    svg.appendChild(inactiveConesLayer);

    // Layer 2: Active FOV Cone (blue live-rotating cone in 3D mode, terracotta cone in Photos/Floor Plan mode)
    if (is3dMode && isPanoMappedOnFloor && activePano.horizontalAngle != null) {
      const cx = (activePano.position.x / 100) * W;
      const cy = (activePano.position.y / 100) * H;
      const viewAngle = ((360 - activePano.horizontalAngle + state.panoYaw) % 360 + 360) % 360;

      activePanoGrad.setAttribute("cx", String(cx));
      activePanoGrad.setAttribute("cy", String(cy));
      activePanoGrad.setAttribute("r", String(activeConeRadius));

      const conePath = document.createElementNS(SVG_NS, "path");
      conePath.setAttribute("id", "pano-active-cone");
      conePath.setAttribute("class", "fov-cone");
      conePath.setAttribute("d", buildFovWedgePath(cx, cy, activeConeRadius, viewAngle, 80));
      conePath.setAttribute("fill", "url(#fov-grad-pano)");
      svg.appendChild(conePath);

      const sidesPath = document.createElementNS(SVG_NS, "path");
      sidesPath.setAttribute("id", "pano-active-sides");
      sidesPath.setAttribute("class", "fov-cone");
      sidesPath.setAttribute("d", buildFovSidesPath(cx, cy, activeConeRadius, viewAngle, 80));
      sidesPath.setAttribute("fill", "none");
      sidesPath.setAttribute("stroke", "rgba(0, 106, 255, 0.55)");
      sidesPath.setAttribute("stroke-width", String((minDim * 0.003).toFixed(2)));
      sidesPath.setAttribute("stroke-linecap", "round");
      sidesPath.setAttribute("stroke-linejoin", "round");
      svg.appendChild(sidesPath);
    } else if (!is3dMode && isPhotoMappedOnFloor) {
      const cx = (activePhoto.loc.position.x / 100) * W;
      const cy = (activePhoto.loc.position.y / 100) * H;
      activePhotoGrad.setAttribute("cx", String(cx));
      activePhotoGrad.setAttribute("cy", String(cy));
      activePhotoGrad.setAttribute("r", String(activeConeRadius));

      const conePath = document.createElementNS(SVG_NS, "path");
      conePath.setAttribute("class", "fov-cone");
      conePath.setAttribute(
        "d",
        buildFovWedgePath(cx, cy, activeConeRadius, activePhoto.loc.viewAngle, activePhoto.loc.horizontalFov)
      );
      conePath.setAttribute("fill", "url(#fov-grad-active)");
      svg.appendChild(conePath);

      const sidesPath = document.createElementNS(SVG_NS, "path");
      sidesPath.setAttribute("class", "fov-cone");
      sidesPath.setAttribute(
        "d",
        buildFovSidesPath(cx, cy, activeConeRadius, activePhoto.loc.viewAngle, activePhoto.loc.horizontalFov)
      );
      sidesPath.setAttribute("fill", "none");
      sidesPath.setAttribute("stroke", "rgba(128, 58, 34, 0.55)");
      sidesPath.setAttribute("stroke-width", String((minDim * 0.003).toFixed(2)));
      sidesPath.setAttribute("stroke-linecap", "round");
      sidesPath.setAttribute("stroke-linejoin", "round");
      svg.appendChild(sidesPath);
    }

    // Layer 3: Both static photo pins (squares) and 3D panorama pins (circles), active pin on top
    const pinsLayer = document.createElementNS(SVG_NS, "g");
    pinsLayer.setAttribute("id", "pins-layer");

    const sortedPhotos = [...floorPhotos].sort((a, b) => {
      if (!is3dMode && a.index === state.currentPhotoIndex) return 1;
      if (!is3dMode && b.index === state.currentPhotoIndex) return -1;
      return a.index - b.index;
    });

    const sortedPanos = [...floorPanos].sort((a, b) => {
      if (is3dMode && a.id === state.currentPanoId) return 1;
      if (is3dMode && b.id === state.currentPanoId) return -1;
      return (a.order || 0) - (b.order || 0);
    });

    if (is3dMode) {
      for (const photo of sortedPhotos) {
        pinsLayer.appendChild(
          createPhotoPinElement(photo, W, H, pinSize, pinRadius, photoStrokeW, false)
        );
      }
      for (const pano of sortedPanos) {
        const isActive = pano.id === state.currentPanoId;
        pinsLayer.appendChild(
          createPanoPinElement(pano, W, H, dotRadius, panoStrokeW, isActive)
        );
      }
    } else {
      for (const pano of sortedPanos) {
        pinsLayer.appendChild(
          createPanoPinElement(pano, W, H, dotRadius, panoStrokeW, false)
        );
      }
      for (const photo of sortedPhotos) {
        const isActive = photo.index === state.currentPhotoIndex;
        pinsLayer.appendChild(
          createPhotoPinElement(photo, W, H, pinSize, pinRadius, photoStrokeW, isActive)
        );
      }
    }

    svg.appendChild(pinsLayer);
    updateHoverCone();
  }

  function showPinTooltip(photo, event) {
    const el = ZV.getDom();
    el.pinTooltip.textContent = photo.roomTitle
      ? `Photo ${photo.index + 1} · ${photo.roomTitle}`
      : `Photo ${photo.index + 1}`;
    el.pinTooltip.classList.remove("hidden");
    positionTooltip(event);
  }

  function positionTooltip(event) {
    const el = ZV.getDom();
    const rect = el.floorplanViewport.getBoundingClientRect();
    el.pinTooltip.style.left = `${event.clientX - rect.left}px`;
    el.pinTooltip.style.top = `${event.clientY - rect.top}px`;
  }

  function hidePinTooltip() {
    ZV.getDom().pinTooltip.classList.add("hidden");
  }

  // ===== Pan & Zoom =====
  function applyTransform() {
    const el = ZV.getDom();
    const state = ZV.state;
    el.floorplanCanvas.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
    el.zoomSlider.value = String(state.zoom);
  }

  function setZoom(nextZoom) {
    ZV.state.zoom = Math.max(0.6, Math.min(3.0, Number(nextZoom)));
    applyTransform();
  }

  function resetZoomAndPan() {
    ZV.state.zoom = 1;
    ZV.state.panX = 0;
    ZV.state.panY = 0;
    applyTransform();
  }

  function bindEvents() {
    const el = ZV.getDom();
    const state = ZV.state;

    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let panStartX = 0;
    let panStartY = 0;

    el.floorplanViewport.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      panStartX = state.panX;
      panStartY = state.panY;
      el.floorplanViewport.classList.add("dragging");
      el.floorplanViewport.setPointerCapture(e.pointerId);
    });

    el.floorplanViewport.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      state.panX = panStartX + (e.clientX - dragStartX);
      state.panY = panStartY + (e.clientY - dragStartY);
      applyTransform();
    });

    function endDrag(e) {
      if (!isDragging) return;
      isDragging = false;
      el.floorplanViewport.classList.remove("dragging");
      if (e && el.floorplanViewport.hasPointerCapture(e.pointerId)) {
        el.floorplanViewport.releasePointerCapture(e.pointerId);
      }
    }

    el.floorplanViewport.addEventListener("pointerup", endDrag);
    el.floorplanViewport.addEventListener("pointercancel", endDrag);

    el.floorplanViewport.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        setZoom(state.zoom + (e.deltaY < 0 ? 0.15 : -0.15));
      },
      { passive: false }
    );

    el.zoomSlider.addEventListener("input", (e) => setZoom(e.target.value));
    el.zoomOutBtn.addEventListener("click", () => setZoom(state.zoom - 0.2));
    el.zoomInBtn.addEventListener("click", () => setZoom(state.zoom + 0.2));
    el.resetZoomBtn.addEventListener("click", resetZoomAndPan);

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => fitStageToViewport());
      ro.observe(el.floorplanViewport);
    } else {
      window.addEventListener("resize", fitStageToViewport);
    }
  }

  ZV.floorplan = {
    renderFloorTabs,
    loadFloorImage,
    renderOverlay,
    updatePanoViewCone,
    fitStageToViewport,
    setZoom,
    resetZoomAndPan,
    bindEvents,
  };
})(window);
