# NestFolio

https://pidogs.github.io/NestFolio

Keep every room, floor plan, and memory of a home.

NestFolio is an interactive, client-side viewer for archived Zillow listing exports. Drop in a saved listing file or a self-contained offline `.zip` archive to browse every photo synced with its exact camera location and field of view on the floor plan, or walk through the 360° 3D Home tour powered by [Photo Sphere Viewer](https://photo-sphere-viewer.js.org/).

## Features

- **Synced Photos & Interactive Floor Plan**: Click any green square on the floor plan to jump to its photo, or browse photos with the live terracotta field-of-view cone tracking each shot.
- **360° 3D Home Tour**: Powered by `@photo-sphere-viewer/core` and `@photo-sphere-viewer/markers-plugin` with off-thread `createImageBitmap` decoding, progressive `512px` → `8K`/`4K` upgrades, floor navigation arrows, continuous gaze preservation across rooms, and a live-rotating view cone on the floor plan.
- **Offline Archive & Listing Uploads**: Drag and drop or select any file—NestFolio detects the format by magic bytes (no file extension required):
  - NestFolio offline `.zip` archives (`PK..`)
  - Zillow `__NEXT_DATA__` JSON, unwrapped `serializedCache`, extensionless `raw` files, or direct `{ property, richMedia }` JSON (`{`)
  - Saved HTML pages containing `<script id="__NEXT_DATA__">` (`<`)
- **Responsive Split Workspace**: Resizable photo/3D and floor plan panes, collapsible thumbnail filmstrip, photo zoom/pan, floor plan pan/zoom, full-screen modes, and keyboard shortcuts (`ArrowLeft`/`ArrowRight`, `WASD` in 3D mode, `+`/`-`/`0` for floor plan zoom).

## Getting Started

### Prerequisites

- Node.js 24+ (or Nix with flakes via `flake.nix` / `direnv`)
- Python 3 (only if using `Houses/archiveHouse.py` to build offline archives)

### Development & Build

```bash
# Optional: enter the Nix dev shell (provides Node.js 24)
nix develop

# Install dependencies
npm install

# Start Vite dev server (includes /__pano-proxy for remote Zillow panos)
npm run dev

# Typecheck & build production bundle into dist/
npm run build

# Preview production build locally (also includes /__pano-proxy)
npm run preview
```

## Archiving a Listing Offline

To get the json data you must pull it from the https://www.zillow.com/view-imx/ page. Add the uuid from the "vrmodels" search parameter from the zillow listing.

Use `Houses/archiveHouse.py` to download all listing photos, floor plans (PNG, SVG, blueprint JSON, 3D `.obj`), 360° panoramas, and agent attribution photos into a single verified `.zip` archive before a listing is taken down:

```bash
# Default: archival high-quality mode (max-res WebP photos, 8K AVIF + 4K JPEG panos, 512px previews)
python3 Houses/archiveHouse.py path/to/listing_raw

# Also bundle the built dist/ viewer inside the zip
python3 Houses/archiveHouse.py path/to/listing_raw --bundle-viewer

# Compact standard mode (1024px WebP photos, 4K panos)
python3 Houses/archiveHouse.py path/to/listing_raw --standard
```

You can drag and drop the generated `.zip` directly into NestFolio—all assets load locally via in-memory `Blob` URLs with no external network requests.

## License

Released under the [MIT License](LICENSE).

Repository: https://github.com/pidogs/NestFolio
