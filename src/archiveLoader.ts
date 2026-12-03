import { unzipSync, type Unzipped } from "fflate";
import { extractImxPayload, normalizeImxData, type RawImxPayload } from "./parser";
import type { NormalizedImxData } from "./types";

export type UploadFileKind = "zip" | "json" | "html" | "unknown";

const activeObjectUrls: string[] = [];

const MIME_BY_EXT: Record<string, string> = {
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".gif": "image/gif",
  ".json": "application/json",
  ".obj": "text/plain",
  ".mtl": "text/plain",
};

/**
 * Inspect leading magic bytes of an uploaded file (ignoring file extensions).
 * - ZIP: PK\x03\x04, PK\x05\x06, or PK\x07\x08
 * - JSON: first non-whitespace byte (after optional UTF-8 BOM) is `{` or `[`
 * - HTML: first non-whitespace byte (after optional UTF-8 BOM) is `<`
 */
export function detectUploadKind(bytes: Uint8Array): UploadFileKind {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const b2 = bytes[2];
    const b3 = bytes[3];
    if (
      (b2 === 0x03 && b3 === 0x04) ||
      (b2 === 0x05 && b3 === 0x06) ||
      (b2 === 0x07 && b3 === 0x08)
    ) {
      return "zip";
    }
  }

  // Skip optional UTF-8 BOM (EF BB BF)
  let offset = 0;
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    offset = 3;
  }

  // Skip ASCII whitespace (\t, \n, \r, space)
  while (offset < bytes.length) {
    const b = bytes[offset];
    if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) {
      offset++;
    } else {
      break;
    }
  }

  if (offset >= bytes.length) return "unknown";

  const first = bytes[offset];
  if (first === 0x7b || first === 0x5b) return "json"; // '{' or '['
  if (first === 0x3c) return "html"; // '<'
  return "unknown";
}

/**
 * Revoke any Blob URLs allocated for a previously loaded archive.
 */
export function revokeArchiveObjectUrls(): void {
  while (activeObjectUrls.length > 0) {
    const url = activeObjectUrls.pop();
    if (url) {
      URL.revokeObjectURL(url);
    }
  }
}

function normalizeZipPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.?\//, "");
}

function guessMimeType(path: string): string {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return "application/octet-stream";
  const ext = path.slice(dot).toLowerCase();
  return MIME_BY_EXT[ext] || "application/octet-stream";
}

function findImxJsonInArchive(entries: Map<string, Uint8Array>): {
  payload: RawImxPayload;
  baseDir: string;
} {
  const decoder = new TextDecoder("utf-8");
  const candidates: string[] = [];

  for (const name of entries.keys()) {
    const lower = name.toLowerCase();
    // Ignore macOS metadata and known non-listing asset JSONs
    if (lower.startsWith("__macosx/") || lower.includes("/__macosx/")) continue;
    if (lower.endsWith("/")) continue;

    const base = name.slice(name.lastIndexOf("/") + 1).toLowerCase();
    if (base === "floor_map_layout.json") continue;
    if (lower.includes("/assets/") || lower.startsWith("assets/")) continue;

    if (base === "data.json") {
      candidates.unshift(name);
    } else if (base.endsWith(".json") || base === "raw" || base.endsWith(".html")) {
      candidates.push(name);
    }
  }

  let lastError: string | null = null;
  for (const name of candidates) {
    const rawBytes = entries.get(name);
    if (!rawBytes || rawBytes.length === 0) continue;
    try {
      const text = decoder.decode(rawBytes);
      const payload = extractImxPayload(text);
      const slash = name.lastIndexOf("/");
      const baseDir = slash >= 0 ? name.slice(0, slash + 1) : "";
      return { payload, baseDir };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(
    lastError
      ? `Archive did not contain a valid Zillow listing JSON (${lastError}).`
      : "Archive does not contain a valid NestFolio/Zillow listing JSON (expected data.json)."
  );
}

/**
 * Extract a NestFolio ZIP archive in-memory, parse its listing JSON, and resolve
 * all referenced local asset paths to same-origin Blob URLs.
 */
export function loadArchiveZip(bytes: Uint8Array): NormalizedImxData {
  let unzipped: Unzipped;
  try {
    unzipped = unzipSync(bytes);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Could not extract ZIP archive: ${msg}`);
  }

  const entries = new Map<string, Uint8Array>();
  for (const [rawName, fileBytes] of Object.entries(unzipped)) {
    const clean = normalizeZipPath(rawName);
    if (clean && !clean.endsWith("/")) {
      entries.set(clean, fileBytes);
    }
  }

  const { payload, baseDir } = findImxJsonInArchive(entries);
  const data = normalizeImxData(payload);

  // Revoke previous archive's object URLs only after the new archive is validated
  revokeArchiveObjectUrls();

  const blobUrlCache = new Map<string, string>();

  function resolveAssetUrl(ref: string): string {
    if (!ref) return ref;
    if (/^(https?:|blob:|data:)/i.test(ref)) return ref;

    const cleanRef = normalizeZipPath(ref);
    const fullKey = baseDir ? `${baseDir}${cleanRef}` : cleanRef;

    const cached = blobUrlCache.get(fullKey) ?? blobUrlCache.get(cleanRef);
    if (cached) return cached;

    const fileBytes = entries.get(fullKey) ?? entries.get(cleanRef);
    if (!fileBytes) return ref;

    const blob = new Blob([fileBytes.slice()], { type: guessMimeType(cleanRef) });
    const objectUrl = URL.createObjectURL(blob);
    activeObjectUrls.push(objectUrl);
    blobUrlCache.set(fullKey, objectUrl);
    if (fullKey !== cleanRef) {
      blobUrlCache.set(cleanRef, objectUrl);
    }
    return objectUrl;
  }

  if (data.property.agentPhotoUrl) {
    data.property.agentPhotoUrl = resolveAssetUrl(data.property.agentPhotoUrl);
  }

  for (const photo of data.photos) {
    photo.url = resolveAssetUrl(photo.url);
    photo.fallbackUrl = resolveAssetUrl(photo.fallbackUrl);
    photo.thumbUrl = resolveAssetUrl(photo.thumbUrl);
  }

  for (const floor of data.floors) {
    floor.primarySrc = resolveAssetUrl(floor.primarySrc);
    floor.fallbackSrc = resolveAssetUrl(floor.fallbackSrc);
  }

  for (const pano of data.panos) {
    pano.pano8k = resolveAssetUrl(pano.pano8k);
    pano.pano4k = resolveAssetUrl(pano.pano4k);
    pano.pano512 = resolveAssetUrl(pano.pano512);
    pano.thumbnail = resolveAssetUrl(pano.thumbnail);
  }

  return data;
}
