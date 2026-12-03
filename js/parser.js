(function (global) {
  "use strict";

  const ZV = (global.NestFolio = global.NestFolio || {});

  function findImxEntryInObject(obj) {
    if (!obj || typeof obj !== "object") return null;
    if (obj.richMedia) return obj;
    for (const key of Object.keys(obj)) {
      const val = obj[key];
      if (val && typeof val === "object" && val.richMedia) {
        return val;
      }
    }
    return null;
  }

  function extractImxPayload(rawText) {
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

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      throw new Error("Could not parse file as JSON: " + err.message);
    }

    // Case 1: Full Next.js __NEXT_DATA__ object (e.g. raw, Untitled-1.json)
    if (
      parsed &&
      parsed.props &&
      parsed.props.pageProps &&
      parsed.props.pageProps.apiClientConfig &&
      parsed.props.pageProps.apiClientConfig.serializedCache
    ) {
      const scRaw = parsed.props.pageProps.apiClientConfig.serializedCache;
      const sc = typeof scRaw === "string" ? JSON.parse(scRaw) : scRaw;
      const entry = findImxEntryInObject(sc);
      if (entry) return entry;
    }

    // Case 2: Unwrapped serializedCache object (e.g. Untitled-2.json)
    const directEntry = findImxEntryInObject(parsed);
    if (directEntry) return directEntry;

    // Case 3: Direct { property, richMedia } payload
    if (parsed && parsed.richMedia) {
      return parsed;
    }

    throw new Error(
      "Unsupported JSON structure. Expected a Zillow IMX file containing richMedia floor plan and photo data."
    );
  }

  function pickBestUrl(mixedSources, preferSmaller) {
    if (!mixedSources) return null;
    const list =
      (mixedSources.webp && mixedSources.webp.length ? mixedSources.webp : mixedSources.jpeg) || [];
    if (!list.length) return null;

    const sorted = [...list].sort((a, b) => (a.width || 0) - (b.width || 0));
    return preferSmaller ? sorted[0].url : sorted[sorted.length - 1].url;
  }

  function computeAspectFromBounds(viz) {
    const b = (viz.svg && viz.svg.bounds) || (viz.png && viz.png.bounds);
    if (b && b.xMax != null && b.xMin != null && b.yMax != null && b.yMin != null) {
      const dx = Math.abs(b.xMax - b.xMin);
      const dy = Math.abs(b.yMax - b.yMin);
      if (dx > 0 && dy > 0) return dx / dy;
    }
    return 4 / 3;
  }

  function normalizeImxData(payload) {
    const prop = payload.property || {};
    const rm = payload.richMedia || {};

    // Map panoId -> title (used to infer room names)
    const panoTitleById = new Map();
    if (Array.isArray(rm.panos)) {
      for (const pano of rm.panos) {
        if (pano && pano.entityId && pano.title) {
          panoTitleById.set(pano.entityId, pano.title);
        }
      }
    }

    // Map photoId -> room metadata
    const roomByPhotoId = new Map();
    if (Array.isArray(rm.rooms)) {
      for (const room of rm.rooms) {
        if (!room || !Array.isArray(room.photoIds)) continue;
        let roomTitle = null;
        if (Array.isArray(room.panoIds)) {
          for (const pid of room.panoIds) {
            if (panoTitleById.has(pid)) {
              roomTitle = panoTitleById.get(pid);
              break;
            }
          }
        }
        for (const photoId of room.photoIds) {
          roomByPhotoId.set(photoId, {
            roomId: room.id,
            floorId: room.floorId,
            roomTitle,
          });
        }
      }
    }

    // Map photoId -> photoLoc.pixel entry
    const photoLocById = new Map();
    const pixelLocs = rm.photoLoc && Array.isArray(rm.photoLoc.pixel) ? rm.photoLoc.pixel : [];
    for (const loc of pixelLocs) {
      if (loc && loc.photoId) {
        photoLocById.set(loc.photoId, loc);
      }
    }

    // Map photoKey -> mlsPhoto details
    const mlsByKey = new Map();
    if (Array.isArray(prop.mlsPhotos)) {
      for (const mp of prop.mlsPhotos) {
        if (mp && mp.photoKey) {
          mlsByKey.set(mp.photoKey, mp);
        }
      }
    }

    // Build ordered photo list
    const photos = [];
    const carousel = Array.isArray(rm.carouselPhotos) ? rm.carouselPhotos : [];

    if (carousel.length > 0) {
      carousel.forEach((item, idx) => {
        const sourceObj = item.highRes || item.mls || {};
        const photoId = sourceObj.id || `photo-${idx + 1}`;
        const mls = mlsByKey.get(photoId);
        const fallbackPropPhoto = Array.isArray(prop.photos) ? prop.photos[idx] : null;

        const url =
          (mls && pickBestUrl(mls.mixedSources, false)) ||
          (fallbackPropPhoto && pickBestUrl(fallbackPropPhoto.mixedSources, false)) ||
          sourceObj.url ||
          "";

        const thumbUrl = (mls && pickBestUrl(mls.mixedSources, true)) || sourceObj.url || url;
        const loc = photoLocById.get(photoId) || null;
        const room = roomByPhotoId.get(photoId) || null;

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
        const loc = photoLocById.get(photoId) || null;
        const room = roomByPhotoId.get(photoId) || null;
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
    const vizByFloorId = new Map();
    if (Array.isArray(rm.visualizations)) {
      for (const viz of rm.visualizations) {
        if (viz && viz.floorId) {
          vizByFloorId.set(viz.floorId, viz);
        }
      }
    }

    const floors = [];
    const boundsByFloorId = new Map();
    const rawFloors = Array.isArray(rm.floors) ? rm.floors : [];
    for (const f of rawFloors) {
      const viz = vizByFloorId.get(f.id) || {};
      const svgSrc =
        (viz.svg && (viz.svg.src || viz.svg.fallbackSrc || viz.svg.withoutFixturesSource)) || "";
      const pngSrc = (viz.png && viz.png.src) || "";
      const bounds = (viz.svg && viz.svg.bounds) || (viz.png && viz.png.bounds) || null;
      if (bounds) boundsByFloorId.set(f.id, bounds);
      floors.push({
        id: f.id,
        name: f.name || "Floor",
        sqft: f.sqft || null,
        entrancePanoId: f.entrancePanoId || null,
        primarySrc: svgSrc || pngSrc,
        fallbackSrc: pngSrc || svgSrc,
        aspect: computeAspectFromBounds(viz),
        bounds,
      });
    }

    if (!floors.length && Array.isArray(rm.visualizations)) {
      rm.visualizations.forEach((viz, idx) => {
        const svgSrc =
          (viz.svg && (viz.svg.src || viz.svg.fallbackSrc || viz.svg.withoutFixturesSource)) || "";
        const pngSrc = (viz.png && viz.png.src) || "";
        const fid = viz.floorId || `floor-${idx + 1}`;
        const bounds = (viz.svg && viz.svg.bounds) || (viz.png && viz.png.bounds) || null;
        if (bounds) boundsByFloorId.set(fid, bounds);
        floors.push({
          id: fid,
          name: `Floor ${idx + 1}`,
          sqft: null,
          entrancePanoId: null,
          primarySrc: svgSrc || pngSrc,
          fallbackSrc: pngSrc || svgSrc,
          aspect: computeAspectFromBounds(viz),
          bounds,
        });
      });
    }

    // Build 3D panoramas + world-to-floor-plan positions
    const worldLocByPanoId = new Map();
    if (rm.panoLoc && Array.isArray(rm.panoLoc.world)) {
      for (const w of rm.panoLoc.world) {
        if (w && w.panoId) {
          worldLocByPanoId.set(w.panoId, w);
        }
      }
    }

    const panos = [];
    if (Array.isArray(rm.panos)) {
      for (const p of rm.panos) {
        if (!p || !p.entityId) continue;
        const w = worldLocByPanoId.get(p.entityId) || null;
        const bounds = boundsByFloorId.get(p.floorId) || (floors[0] && floors[0].bounds) || null;
        let position = null;
        if (w && w.center && bounds) {
          const dx = bounds.xMax - bounds.xMin;
          const dy = bounds.yMax - bounds.yMin;
          if (dx > 0 && dy > 0) {
            position = {
              x: ((w.center.x - bounds.xMin) / dx) * 100,
              y: ((bounds.yMax - w.center.y) / dy) * 100,
            };
          }
        }
        const tex = p.textureFileUrls || {};
        panos.push({
          id: p.entityId,
          floorId: p.floorId || (floors[0] && floors[0].id) || null,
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
          destinations: Array.isArray(p.destinations)
            ? p.destinations.map((d) => ({
                destId: d.destEntityId,
                title: d.title || "Next",
                departureAngle: typeof d.departureAngle === "number" ? d.departureAngle : 0,
                panoRelativeAngle: typeof d.panoRelativeAngle === "number" ? d.panoRelativeAngle : 0,
              }))
            : [],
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
        brokerName: (prop.attributionInfo && prop.attributionInfo.brokerName) || null,
        defaultStartingFloor: rm.defaultStartingFloor || (floors[0] && floors[0].id) || null,
      },
      photos,
      floors,
      panos,
    };
  }

  ZV.parser = {
    extractImxPayload,
    normalizeImxData,
  };
})(window);
