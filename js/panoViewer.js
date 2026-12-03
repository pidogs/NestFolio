(function (global) {
  "use strict";

  const ZV = (global.NestFolio = global.NestFolio || {});

  const LON_SEG = 48;
  const LAT_SEG = 24;

  const MIN_PERSPECTIVE = 280;
  const MAX_PERSPECTIVE = 2400;
  const DEFAULT_PERSPECTIVE = 420;
  const MAX_PITCH = 85; // Full spherical look up to ceiling & down to floor
  const MAX_SLICE_ANGLE = 45;
  const CLICK_MAX_TRAVEL_PX = 6;
  const WHEEL_ZOOM_FACTOR = 1.12;
  const STEP_DURATION_MS = 210;

  const loadedImages = new Map(); // url -> Promise<HTMLImageElement | null>
  const arrowBtnByDestId = new Map();

  let currentImg = null;
  let highlightedDestId = null;
  let isStepping = false;
  let loadToken = 0;
  let renderScheduled = false;
  let canvasDpr = 1;

  // Precomputed unit-sphere mesh vertices: (LAT_SEG + 1) rows x (LON_SEG + 1) cols
  const VERTS_PER_ROW = LON_SEG + 1;
  const TOTAL_VERTS = (LAT_SEG + 1) * VERTS_PER_ROW;
  const vertX = new Float32Array(TOTAL_VERTS);
  const vertY = new Float32Array(TOTAL_VERTS);
  const vertZ = new Float32Array(TOTAL_VERTS);
  const vertU = new Float32Array(TOTAL_VERTS);
  const vertV = new Float32Array(TOTAL_VERTS);

  // Projected screen coords + camera-space depth (reused every frame without GC allocations)
  const projX = new Float32Array(TOTAL_VERTS);
  const projY = new Float32Array(TOTAL_VERTS);
  const projZ = new Float32Array(TOTAL_VERTS);
  const projVis = new Uint8Array(TOTAL_VERTS);

  function buildSphereMesh() {
    let idx = 0;
    for (let j = 0; j <= LAT_SEG; j++) {
      const v = j / LAT_SEG;
      const lat = (v - 0.5) * Math.PI; // -PI/2 (zenith/ceiling) .. +PI/2 (nadir/floor)
      const cosLat = Math.cos(lat);
      const sinLat = Math.sin(lat);

      for (let i = 0; i <= LON_SEG; i++) {
        const u = i / LON_SEG;
        const lon = (u - 0.5) * 2 * Math.PI; // -PI .. +PI, 0 at center

        vertX[idx] = cosLat * Math.sin(lon);
        vertY[idx] = sinLat;
        vertZ[idx] = -cosLat * Math.cos(lon);
        vertU[idx] = u;
        vertV[idx] = v;
        idx++;
      }
    }
  }
  buildSphereMesh();

  function ensureImageLoaded(url) {
    if (!url) return Promise.resolve(null);
    if (loadedImages.has(url)) return loadedImages.get(url);

    const promise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    loadedImages.set(url, promise);
    return promise;
  }

  function getHiResUrl(pano) {
    return (pano && (pano.pano8k || pano.pano4k || pano.pano512)) || "";
  }

  function getPanoById(id) {
    return ZV.state.panos.find((p) => p.id === id) || null;
  }

  function normalizeAngle(deg) {
    let a = deg % 360;
    if (a > 180) a -= 360;
    if (a <= -180) a += 360;
    return a;
  }

  function resizeCanvas() {
    const el = ZV.getDom();
    const vp = el.panoViewport;
    const canvas = el.panoCanvas;
    if (!vp || !canvas) return;

    const w = vp.clientWidth;
    const h = vp.clientHeight;
    if (!w || !h) return;

    canvasDpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(w * canvasDpr);
    const targetH = Math.round(h * canvasDpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    requestRender();
  }

  function drawTexturedTriangle(ctx, img, imgW, imgH, x0, y0, u0, v0, x1, y1, u1, v1, x2, y2, u2, v2, expandPx) {
    const du1 = u1 - u0;
    const dv1 = v1 - v0;
    const du2 = u2 - u0;
    const dv2 = v2 - v0;
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-4) return;

    const dx1 = x1 - x0;
    const dy1 = y1 - y0;
    const dx2 = x2 - x0;
    const dy2 = y2 - y0;

    const invDet = 1 / det;
    const a = (dx1 * dv2 - dx2 * dv1) * invDet;
    const b = (dy1 * dv2 - dy2 * dv1) * invDet;
    const c = (dx2 * du1 - dx1 * du2) * invDet;
    const d = (dy2 * du1 - dy1 * du2) * invDet;
    const e = x0 - a * u0 - c * v0;
    const f = y0 - b * u0 - d * v0;

    // Expand each edge strictly outward along its perpendicular normal so even
    // the diagonal hypotenuse overlaps cleanly with zero anti-aliased hairlines
    const cross = dx1 * dy2 - dy1 * dx2;
    const sign = cross >= 0 ? 1 : -1;

    // Outward unit normals for edges e01 (P0->P1), e12 (P1->P2), e20 (P2->P0)
    const e01x = x1 - x0, e01y = y1 - y0;
    const e12x = x2 - x1, e12y = y2 - y1;
    const e20x = x0 - x2, e20y = y0 - y2;

    const l01 = Math.hypot(e01x, e01y) || 1;
    const l12 = Math.hypot(e12x, e12y) || 1;
    const l20 = Math.hypot(e20x, e20y) || 1;

    const n01x = (sign * e01y) / l01, n01y = (-sign * e01x) / l01;
    const n12x = (sign * e12y) / l12, n12y = (-sign * e12x) / l12;
    const n20x = (sign * e20y) / l20, n20y = (-sign * e20x) / l20;

    const cx0 = x0 + (n20x + n01x) * expandPx;
    const cy0 = y0 + (n20y + n01y) * expandPx;
    const cx1 = x1 + (n01x + n12x) * expandPx;
    const cy1 = y1 + (n01y + n12y) * expandPx;
    const cx2 = x2 + (n12x + n20x) * expandPx;
    const cy2 = y2 + (n12y + n20y) * expandPx;

    // Tight source sub-rect (padded by 4px) so expanded clip edges always sample real pixels
    const pad = 4;
    const minU = Math.max(0, Math.floor(Math.min(u0, u1, u2)) - pad);
    const minV = Math.max(0, Math.floor(Math.min(v0, v1, v2)) - pad);
    const maxU = Math.min(imgW, Math.ceil(Math.max(u0, u1, u2)) + pad);
    const maxV = Math.min(imgH, Math.ceil(Math.max(v0, v1, v2)) + pad);
    const spanU = maxU - minU;
    const spanV = maxV - minV;
    if (spanU <= 0 || spanV <= 0) return;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx0, cy0);
    ctx.lineTo(cx1, cy1);
    ctx.lineTo(cx2, cy2);
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(a, b, c, d, e, f);
    ctx.drawImage(img, minU, minV, spanU, spanV, minU, minV, spanU, spanV);

    // Wrap horizontal seam (u = 0 / u = imgW) so expanded clip edges sample real pixels instead of black
    if (minU === 0) {
      const wrapW = Math.min(pad * 2, imgW);
      ctx.drawImage(img, imgW - wrapW, minV, wrapW, spanV, -wrapW, minV, wrapW, spanV);
    }
    if (maxU === imgW) {
      const wrapW = Math.min(pad * 2, imgW);
      ctx.drawImage(img, 0, minV, wrapW, spanV, imgW, minV, wrapW, spanV);
    }
    ctx.restore();
  }

  function renderSphereFrame() {
    renderScheduled = false;
    const el = ZV.getDom();
    const state = ZV.state;
    if (state.mode !== "3d") return;

    const canvas = el.panoCanvas;
    if (!canvas || !canvas.width || !canvas.height) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cw = canvas.width;
    const ch = canvas.height;

    if (!currentImg || !currentImg.naturalWidth) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      return;
    }

    const imgW = currentImg.naturalWidth;
    const imgH = currentImg.naturalHeight;
    const cx = cw / 2;
    const cy = ch / 2;
    const focal = state.panoPerspective * canvasDpr;

    const yawRad = (state.panoYaw * Math.PI) / 180;
    const pitchRad = (state.panoPitch * Math.PI) / 180;
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    const cosP = Math.cos(pitchRad);
    const sinP = Math.sin(pitchRad);

    // 1. Project all sphere vertices to screen space
    for (let k = 0; k < TOTAL_VERTS; k++) {
      const vx = vertX[k];
      const vy = vertY[k];
      const vz = vertZ[k];

      // Rotate around Y (yaw)
      const x1 = vx * cosY + vz * sinY;
      const z1 = -vx * sinY + vz * cosY;

      // Rotate around X (pitch)
      const y2 = vy * cosP - z1 * sinP;
      const z2 = vy * sinP + z1 * cosP;

      if (z2 < -0.04) {
        const depth = -z2;
        const invZ = focal / depth;
        projX[k] = cx + x1 * invZ;
        projY[k] = cy + y2 * invZ;
        projZ[k] = depth;
        projVis[k] = 1;
      } else {
        projVis[k] = 0;
      }
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const expandPx = 1.15 * canvasDpr;
    const margin = 60 * canvasDpr;

    function projectSpherePoint(u, v) {
      const lat = (v - 0.5) * Math.PI;
      const lon = (u - 0.5) * 2 * Math.PI;
      const cosLat = Math.cos(lat);
      const vx = cosLat * Math.sin(lon);
      const vy = Math.sin(lat);
      const vz = -cosLat * Math.cos(lon);

      const x1 = vx * cosY + vz * sinY;
      const z1 = -vx * sinY + vz * cosY;
      const y2 = vy * cosP - z1 * sinP;
      const z2 = vy * sinP + z1 * cosP;
      if (z2 >= -0.04) return null;
      const depth = -z2;
      const invZ = focal / depth;
      return { x: cx + x1 * invZ, y: cy + y2 * invZ, z: depth };
    }

    function drawQuadAdaptive(uA, uB, vA, vB, x00, y00, z00, x10, y10, z10, x01, y01, z01, x11, y11, z11, level) {
      // Frustum cull sub-quads outside the viewport
      if (
        (x00 < -margin && x10 < -margin && x01 < -margin && x11 < -margin) ||
        (x00 > cw + margin && x10 > cw + margin && x01 > cw + margin && x11 > cw + margin) ||
        (y00 < -margin && y10 < -margin && y01 < -margin && y11 < -margin) ||
        (y00 > ch + margin && y10 > ch + margin && y01 > ch + margin && y11 > ch + margin)
      ) {
        return;
      }

      const minZ = Math.min(z00, z10, z01, z11);
      const maxZ = Math.max(z00, z10, z01, z11);

      if (level < 2 && maxZ / minZ > 1.045) {
        const uM = (uA + uB) * 0.5;
        const vM = (vA + vB) * 0.5;
        const pTop = projectSpherePoint(uM, vA);
        const pBot = projectSpherePoint(uM, vB);
        const pLeft = projectSpherePoint(uA, vM);
        const pRight = projectSpherePoint(uB, vM);
        const pCenter = projectSpherePoint(uM, vM);

        if (pTop && pBot && pLeft && pRight && pCenter) {
          const next = level + 1;
          drawQuadAdaptive(uA, uM, vA, vM, x00, y00, z00, pTop.x, pTop.y, pTop.z, pLeft.x, pLeft.y, pLeft.z, pCenter.x, pCenter.y, pCenter.z, next);
          drawQuadAdaptive(uM, uB, vA, vM, pTop.x, pTop.y, pTop.z, x10, y10, z10, pCenter.x, pCenter.y, pCenter.z, pRight.x, pRight.y, pRight.z, next);
          drawQuadAdaptive(uA, uM, vM, vB, pLeft.x, pLeft.y, pLeft.z, pCenter.x, pCenter.y, pCenter.z, x01, y01, z01, pBot.x, pBot.y, pBot.z, next);
          drawQuadAdaptive(uM, uB, vM, vB, pCenter.x, pCenter.y, pCenter.z, pRight.x, pRight.y, pRight.z, pBot.x, pBot.y, pBot.z, x11, y11, z11, next);
          return;
        }
      }

      const u0 = uA * imgW, u1 = uB * imgW;
      const v0 = vA * imgH, v1 = vB * imgH;
      drawTexturedTriangle(ctx, currentImg, imgW, imgH, x00, y00, u0, v0, x10, y10, u1, v0, x01, y01, u0, v1, expandPx);
      drawTexturedTriangle(ctx, currentImg, imgW, imgH, x10, y10, u1, v0, x11, y11, u1, v1, x01, y01, u0, v1, expandPx);
    }

    // 2. Draw visible front-hemisphere quads (adaptively subdivided near screen edges)
    for (let j = 0; j < LAT_SEG; j++) {
      const row0 = j * VERTS_PER_ROW;
      const row1 = (j + 1) * VERTS_PER_ROW;
      const isTopPole = j === 0;
      const isBotPole = j === LAT_SEG - 1;

      for (let i = 0; i < LON_SEG; i++) {
        const k00 = row0 + i;
        const k10 = row0 + i + 1;
        const k01 = row1 + i;
        const k11 = row1 + i + 1;

        if (!projVis[k00] || !projVis[k10] || !projVis[k01] || !projVis[k11]) continue;

        const x00 = projX[k00], y00 = projY[k00];
        const x10 = projX[k10], y10 = projY[k10];
        const x01 = projX[k01], y01 = projY[k01];
        const x11 = projX[k11], y11 = projY[k11];

        // Frustum cull quads completely outside the viewport
        if (
          (x00 < -margin && x10 < -margin && x01 < -margin && x11 < -margin) ||
          (x00 > cw + margin && x10 > cw + margin && x01 > cw + margin && x11 > cw + margin) ||
          (y00 < -margin && y10 < -margin && y01 < -margin && y11 < -margin) ||
          (y00 > ch + margin && y10 > ch + margin && y01 > ch + margin && y11 > ch + margin)
        ) {
          continue;
        }

        const uA = vertU[k00], uB = vertU[k10];
        const vA = vertV[k00], vB = vertV[k01];
        const u0 = uA * imgW, u1 = uB * imgW;
        const v0 = vA * imgH, v1 = vB * imgH;

        if (isTopPole) {
          const uMid = (u0 + u1) * 0.5;
          drawTexturedTriangle(
            ctx, currentImg, imgW, imgH,
            x00, y00, uMid, v0,
            x01, y01, u0, v1,
            x11, y11, u1, v1,
            expandPx
          );
        } else if (isBotPole) {
          const uMid = (u0 + u1) * 0.5;
          drawTexturedTriangle(
            ctx, currentImg, imgW, imgH,
            x00, y00, u0, v0,
            x10, y10, u1, v0,
            x01, y01, uMid, v1,
            expandPx
          );
        } else {
          drawQuadAdaptive(
            uA, uB, vA, vB,
            x00, y00, projZ[k00],
            x10, y10, projZ[k10],
            x01, y01, projZ[k01],
            x11, y11, projZ[k11],
            0
          );
        }
      }
    }
  }

  function requestRender() {
    if (renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(renderSphereFrame);
  }

  function updateCameraTransform() {
    const el = ZV.getDom();
    const state = ZV.state;

    // Sync CSS 3D arrow overlay with the exact same perspective, pitch, and yaw
    el.panoViewport.style.perspective = `${state.panoPerspective.toFixed(2)}px`;
    el.panoWorld.style.transform =
      `translateZ(${state.panoPerspective.toFixed(2)}px) rotateX(${state.panoPitch.toFixed(2)}deg) rotateY(${state.panoYaw.toFixed(2)}deg)`;

    requestRender();

    if (state.mode === "3d") {
      ZV.floorplan.updatePanoViewCone();
    }
  }

  function setHighlightedDestination(destId) {
    const el = ZV.getDom();
    if (highlightedDestId === destId) return;

    if (highlightedDestId && arrowBtnByDestId.has(highlightedDestId)) {
      arrowBtnByDestId.get(highlightedDestId).classList.remove("slice-active");
    }
    highlightedDestId = destId;

    if (destId && arrowBtnByDestId.has(destId)) {
      arrowBtnByDestId.get(destId).classList.add("slice-active");
      el.panoViewport.classList.add("slice-clickable");
    } else {
      el.panoViewport.classList.remove("slice-clickable");
    }
  }

  function getDestinationForClientX(clientX) {
    const el = ZV.getDom();
    const state = ZV.state;
    const pano = getPanoById(state.currentPanoId);
    if (!pano || !Array.isArray(pano.destinations) || !pano.destinations.length) {
      return null;
    }

    const rect = el.panoViewport.getBoundingClientRect();
    if (!rect.width) return null;

    const offsetX = clientX - rect.left - rect.width / 2;
    const clickYaw = normalizeAngle(
      state.panoYaw + Math.atan(offsetX / state.panoPerspective) * (180 / Math.PI)
    );

    let bestDest = null;
    let bestDiff = Infinity;
    for (let i = 0; i < pano.destinations.length; i++) {
      const dest = pano.destinations[i];
      if (!getPanoById(dest.destId)) continue;
      const diff = Math.abs(normalizeAngle(dest.departureAngle - clickYaw));
      if (diff < bestDiff) {
        bestDiff = diff;
        bestDest = dest;
      }
    }

    return bestDest && bestDiff <= MAX_SLICE_ANGLE ? bestDest : null;
  }

  function renderStreetViewArrows(pano) {
    const el = ZV.getDom();
    el.panoArrowsLayer.innerHTML = "";
    el.panoStepChips.innerHTML = "";
    arrowBtnByDestId.clear();
    highlightedDestId = null;
    el.panoViewport.classList.remove("slice-clickable");

    if (!pano || !Array.isArray(pano.destinations)) return;

    pano.destinations.forEach((dest) => {
      const targetPano = getPanoById(dest.destId);
      if (!targetPano) return;

      const anchor = document.createElement("div");
      anchor.className = "sv-arrow-anchor";
      anchor.style.transform = `rotateY(${(-dest.departureAngle).toFixed(2)}deg) translateZ(-340px) translateY(225px)`;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sv-arrow-btn";
      btn.title = `Step to ${dest.title}`;
      btn.setAttribute("aria-label", `Step to ${dest.title}`);

      btn.innerHTML = `
        <span class="sv-arrow-label">${ZV.escapeHtml(dest.title)}</span>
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
      `;

      btn.addEventListener("pointerdown", (e) => e.stopPropagation());
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        stepToDestination(dest);
      });

      anchor.appendChild(btn);
      el.panoArrowsLayer.appendChild(anchor);
      arrowBtnByDestId.set(dest.destId, btn);

      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "pano-step-chip";
      chip.innerHTML = `<span>&#8593;</span><span>${ZV.escapeHtml(dest.title)}</span>`;
      chip.addEventListener("click", () => stepToDestination(dest));
      el.panoStepChips.appendChild(chip);
    });
  }

  function stepToDestination(dest) {
    if (isStepping) return;
    const state = ZV.state;
    const targetPano = getPanoById(dest.destId);
    if (!targetPano) return;

    isStepping = true;
    setHighlightedDestination(null);

    const readyPromise = ensureImageLoaded(targetPano.pano512 || getHiResUrl(targetPano));
    ensureImageLoaded(getHiResUrl(targetPano));

    const startTime = performance.now();
    const startPersp = state.panoPerspective;
    const targetPersp = Math.min(MAX_PERSPECTIVE, startPersp * 1.18);
    const startYaw = state.panoYaw;
    const yawDelta = normalizeAngle(dest.departureAngle - startYaw) * 0.25;
    const startPitch = state.panoPitch;
    const nextYaw = normalizeAngle(dest.departureAngle + (dest.panoRelativeAngle || 0));

    function animateFrame(now) {
      const t = Math.min(1, (now - startTime) / STEP_DURATION_MS);
      const ease = 1 - Math.pow(1 - t, 3);

      state.panoPerspective = startPersp + (targetPersp - startPersp) * ease;
      state.panoYaw = normalizeAngle(startYaw + yawDelta * ease);
      state.panoPitch = startPitch * (1 - ease * 0.5);
      updateCameraTransform();

      if (t < 1) {
        requestAnimationFrame(animateFrame);
      } else {
        readyPromise.then(() => {
          loadPano(targetPano.id, nextYaw, startPersp);
          isStepping = false;
        });
      }
    }

    requestAnimationFrame(animateFrame);
  }

  function loadPano(panoId, overrideYaw, overridePerspective) {
    const el = ZV.getDom();
    const state = ZV.state;
    const pano = getPanoById(panoId) || state.panos[0];
    if (!pano) return;

    state.currentPanoId = pano.id;
    state.panoYaw = typeof overrideYaw === "number" ? overrideYaw : pano.startAngle || 0;
    state.panoPitch = 0;
    state.panoPerspective =
      typeof overridePerspective === "number"
        ? Math.max(MIN_PERSPECTIVE, Math.min(MAX_PERSPECTIVE, overridePerspective))
        : DEFAULT_PERSPECTIVE;

    if (pano.floorId && pano.floorId !== state.currentFloorId) {
      state.currentFloorId = pano.floorId;
      ZV.floorplan.renderFloorTabs();
      ZV.floorplan.loadFloorImage(state.currentFloorId);
    }

    el.panoRoomPill.textContent = pano.title || "3D Home";
    renderStreetViewArrows(pano);
    resizeCanvas();
    updateCameraTransform();

    // Progressive loading: instant 512px preview -> 8K AVIF (with 4K JPG fallback)
    const token = ++loadToken;
    const hiResUrl = pano.pano8k || pano.pano4k;
    const fallbackUrl = pano.pano4k && pano.pano4k !== hiResUrl ? pano.pano4k : null;

    if (pano.pano512) {
      ensureImageLoaded(pano.pano512).then((img) => {
        if (token !== loadToken || !img) return;
        // Only apply preview if hi-res hasn't already finished
        if (!currentImg || currentImg.src !== hiResUrl) {
          currentImg = img;
          requestRender();
        }
      });
    }

    if (hiResUrl && hiResUrl !== pano.pano512) {
      el.panoLoadingPill.textContent = pano.pano8k ? "Loading 8K..." : "Loading 4K...";
      el.panoLoadingPill.classList.remove("hidden");

      ensureImageLoaded(hiResUrl).then((img) => {
        if (token !== loadToken) return;
        if (img) {
          currentImg = img;
          requestRender();
          el.panoLoadingPill.classList.add("hidden");
        } else if (fallbackUrl) {
          ensureImageLoaded(fallbackUrl).then((fbImg) => {
            if (token !== loadToken) return;
            if (fbImg) {
              currentImg = fbImg;
              requestRender();
            }
            el.panoLoadingPill.classList.add("hidden");
          });
        } else {
          el.panoLoadingPill.classList.add("hidden");
        }
      });
    } else {
      el.panoLoadingPill.classList.add("hidden");
    }

    // Background-preload neighboring panos (512px + 8K AVIF)
    if (Array.isArray(pano.destinations)) {
      pano.destinations.forEach((d) => {
        const neighbor = getPanoById(d.destId);
        if (neighbor) {
          ensureImageLoaded(neighbor.pano512);
          ensureImageLoaded(getHiResUrl(neighbor));
        }
      });
    }

    ZV.floorplan.renderOverlay();
  }

  function stepTowardForwardArrow() {
    const state = ZV.state;
    const pano = getPanoById(state.currentPanoId);
    if (!pano || !pano.destinations || !pano.destinations.length) return;

    let bestDest = null;
    let bestDiff = Infinity;
    for (const d of pano.destinations) {
      const diff = Math.abs(normalizeAngle(d.departureAngle - state.panoYaw));
      if (diff < bestDiff) {
        bestDiff = diff;
        bestDest = d;
      }
    }
    if (bestDest && bestDiff <= MAX_SLICE_ANGLE) {
      stepToDestination(bestDest);
    }
  }

  function bindEvents() {
    const el = ZV.getDom();
    const state = ZV.state;

    let isDragging = false;
    let pointerDownOnViewport = false;
    let lastX = 0;
    let lastY = 0;
    let totalTravel = 0;

    el.panoViewport.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || isStepping) return;
      if (e.target && e.target.closest("button, .pano-top-hud, .pano-bottom-hud")) return;

      isDragging = true;
      pointerDownOnViewport = true;
      lastX = e.clientX;
      lastY = e.clientY;
      totalTravel = 0;
      el.panoViewport.classList.add("dragging");
      el.panoViewport.setPointerCapture(e.pointerId);
    });

    el.panoViewport.addEventListener("pointermove", (e) => {
      if (!isDragging) {
        if (isStepping || (e.target && e.target.closest("button, .pano-top-hud, .pano-bottom-hud"))) {
          setHighlightedDestination(null);
          return;
        }
        const sliceDest = getDestinationForClientX(e.clientX);
        setHighlightedDestination(sliceDest ? sliceDest.destId : null);
        return;
      }

      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      totalTravel += Math.hypot(dx, dy);

      if (totalTravel >= CLICK_MAX_TRAVEL_PX) {
        setHighlightedDestination(null);
      }

      const dYaw = Math.atan(dx / state.panoPerspective) * (180 / Math.PI);
      const dPitch = Math.atan(dy / state.panoPerspective) * (180 / Math.PI);

      state.panoYaw = normalizeAngle(state.panoYaw - dYaw);
      state.panoPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, state.panoPitch + dPitch));
      updateCameraTransform();
    });

    function finishPointer(e, allowClickStep) {
      if (!isDragging) return;
      isDragging = false;
      el.panoViewport.classList.remove("dragging");
      if (e && el.panoViewport.hasPointerCapture(e.pointerId)) {
        el.panoViewport.releasePointerCapture(e.pointerId);
      }

      if (allowClickStep && pointerDownOnViewport && totalTravel < CLICK_MAX_TRAVEL_PX && !isStepping) {
        const dest = getDestinationForClientX(e.clientX);
        if (dest) {
          stepToDestination(dest);
        }
      }
      pointerDownOnViewport = false;
    }

    el.panoViewport.addEventListener("pointerup", (e) => finishPointer(e, true));
    el.panoViewport.addEventListener("pointercancel", (e) => finishPointer(e, false));
    el.panoViewport.addEventListener("pointerleave", () => {
      if (!isDragging) setHighlightedDestination(null);
    });

    el.panoViewport.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (isStepping) return;
        const factor = e.deltaY < 0 ? WHEEL_ZOOM_FACTOR : 1 / WHEEL_ZOOM_FACTOR;
        state.panoPerspective = Math.max(
          MIN_PERSPECTIVE,
          Math.min(MAX_PERSPECTIVE, state.panoPerspective * factor)
        );
        updateCameraTransform();
      },
      { passive: false }
    );

    el.panoFullscreenBtn.addEventListener("click", () => {
      if (!document.fullscreenElement) {
        el.panoPane.requestFullscreen && el.panoPane.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen && document.exitFullscreen().catch(() => {});
      }
    });

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => resizeCanvas());
      ro.observe(el.panoViewport);
    } else {
      window.addEventListener("resize", resizeCanvas);
    }
  }

  ZV.panoViewer = {
    loadPano,
    getPanoById,
    stepTowardForwardArrow,
    updateCameraTransform,
    resizeCanvas,
    bindEvents,
  };
})(window);
