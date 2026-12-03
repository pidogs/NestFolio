export type ViewerMode = "photos" | "floorplan" | "3d";

export interface Point2D {
  x: number;
  y: number;
}

export interface FloorBounds {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface PhotoLocation {
  photoId: string;
  floorId: string;
  position: Point2D;
  viewAngle: number;
  horizontalFov?: number;
}

export interface PhotoItem {
  index: number;
  id: string;
  url: string;
  fallbackUrl: string;
  thumbUrl: string;
  caption: string;
  loc: PhotoLocation | null;
  roomTitle: string | null;
  floorId: string | null;
}

export interface FloorInfo {
  id: string;
  name: string;
  sqft: number | null;
  entrancePanoId: string | null;
  primarySrc: string;
  fallbackSrc: string;
  aspect: number;
  bounds: FloorBounds | null;
}

export interface PanoDestination {
  destId: string;
  title: string;
  departureAngle: number;
  panoRelativeAngle: number;
}

export interface PanoItem {
  id: string;
  floorId: string | null;
  title: string;
  startAngle: number;
  fov: number;
  horizontalAngle: number | null;
  order: number;
  position: Point2D | null;
  pano8k: string;
  pano4k: string;
  pano512: string;
  thumbnail: string;
  destinations: PanoDestination[];
}

export interface PropertyMetadata {
  address: string;
  price: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  sqft: number | null;
  agentName: string | null;
  agentPhotoUrl: string | null;
  brokerName: string | null;
  defaultStartingFloor: string | null;
}

export interface NormalizedImxData {
  property: PropertyMetadata;
  photos: PhotoItem[];
  floors: FloorInfo[];
  panos: PanoItem[];
}

export interface AppState {
  property: PropertyMetadata | null;
  photos: PhotoItem[];
  floors: FloorInfo[];
  panos: PanoItem[];
  currentPhotoIndex: number;
  currentFloorId: string | null;
  currentPanoId: string | null;
  panoYaw: number;
  panoPitch: number;
  mode: ViewerMode;
  sidebarCollapsed: boolean;
  filmstripOpen: boolean;
  hoveredPhotoIndex: number | null;
  zoom: number;
  panX: number;
  panY: number;
  photoZoom: number;
  photoPanX: number;
  photoPanY: number;
  floorAspect: number;
}

export interface DomElements {
  uploadScreen: HTMLElement;
  dropZone: HTMLElement;
  fileInput: HTMLInputElement;
  reloadFileInput: HTMLInputElement;
  togglePasteBtn: HTMLButtonElement;
  pasteContainer: HTMLElement;
  pasteInput: HTMLTextAreaElement;
  loadPasteBtn: HTMLButtonElement;
  uploadError: HTMLElement;

  viewerApp: HTMLElement;
  headerAddress: HTMLElement;
  tabPhotos: HTMLButtonElement;
  tabFloorplan: HTMLButtonElement;
  tab3d: HTMLButtonElement;
  loadNewBtn: HTMLButtonElement;

  mainContent: HTMLElement;
  photoPane: HTMLElement;
  photoStage: HTMLElement;
  photoZoomReset: HTMLButtonElement;
  panoPane: HTMLElement;
  panoViewport: HTMLElement;
  panoPsvContainer: HTMLElement;
  panoRoomPill: HTMLElement;
  panoLoadingPill: HTMLElement;
  panoFullscreenBtn: HTMLButtonElement;
  panoStepChips: HTMLElement;
  splitDivider: HTMLElement;
  agentOverlay: HTMLElement;
  agentAvatar: HTMLElement;
  agentName: HTMLElement;
  mainPhoto: HTMLImageElement;
  prevPhotoBtn: HTMLButtonElement;
  nextPhotoBtn: HTMLButtonElement;
  fullscreenBtn: HTMLButtonElement;
  photoRoomName: HTMLElement;
  photoCounterSep: HTMLElement;
  photoCounter: HTMLElement;
  filmstripToggleBtn: HTMLButtonElement;
  filmstrip: HTMLElement;

  sidebarPane: HTMLElement;
  sidebarSqft: HTMLElement;
  sidebarPriceBeds: HTMLElement;
  sidebarInstruction: HTMLElement;
  floorSelector: HTMLElement;
  resetZoomBtn: HTMLButtonElement;
  expandFloorplanBtn: HTMLButtonElement;
  floorplanViewport: HTMLElement;
  floorplanCanvas: HTMLElement;
  floorplanStage: HTMLElement;
  floorplanImg: HTMLImageElement;
  floorplanOverlay: SVGSVGElement;
  pinTooltip: HTMLElement;
  unmappedNotice: HTMLElement;
  zoomOutBtn: HTMLButtonElement;
  zoomInBtn: HTMLButtonElement;
  zoomSlider: HTMLInputElement;

  fpPreviewCard: HTMLElement;
  fpPreviewImg: HTMLImageElement;
  fpPreviewTitle: HTMLElement;
  fpPreviewOpenBtn: HTMLButtonElement;

  toggleSidebarBtn: HTMLButtonElement;
}

export interface FloorplanCallbacks {
  setMode: (mode: ViewerMode) => void;
  selectPhoto: (index: number) => void;
  loadPano: (panoId: string) => void;
}
