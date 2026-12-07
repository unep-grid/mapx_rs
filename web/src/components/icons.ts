// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Interface glyphs by MapX role (board 03). MapX uses Font Awesome 4.7
 * metaphors; MapX 2.0 draws them with lucide (D-15). Components name icons
 * by role, never by lucide name, so the set can change in one place.
 */
import {
  Archive,
  ArchiveRestore,
  Bell,
  Binoculars,
  Bookmark,
  BookmarkX,
  BookOpen,
  CalendarDays,
  ChartColumn,
  ChartPie,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleSlash,
  CircleStop,
  CircleUser,
  CircleX,
  CloudDownload,
  CloudUpload,
  CodeXml,
  Crop,
  Database,
  Crosshair,
  Ellipsis,
  Expand,
  ExternalLink,
  Grid3x3,
  Eye,
  File,
  FileCode,
  FileText,
  FireExtinguisher,
  Flag,
  Folder,
  FolderOpen,
  FolderPlus,
  Forward,
  Globe,
  HardDrive,
  HeartPulse,
  Hourglass,
  House,
  Info,
  KeyRound,
  Languages,
  Layers,
  Leaf,
  Lightbulb,
  Link2,
  ListTree,
  LoaderCircle,
  Lock,
  LockOpen,
  type LucideIcon,
  Map as MapIcon,
  MapPin,
  Menu,
  Minus,
  Moon,
  Mountain,
  Navigation2,
  Paintbrush,
  Pause,
  Pencil,
  PenTool,
  PieChart,
  Pin,
  Plane,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  RotateCw,
  Scan,
  Search,
  Send,
  Settings,
  Share2,
  Shield,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  SquareStack,
  SquareTerminal,
  Star,
  Table,
  TableProperties,
  Tag,
  ToggleLeft,
  ToggleRight,
  Trash2,
  TreePine,
  TriangleAlert,
  Undo2,
  Unlink,
  Upload,
  UserCog,
  UserPlus,
  Users,
  Waves,
  X,
} from 'lucide-react';

export type { LucideIcon };

/** Map controls, in the order of the control group (board 05). */
export const controlIcons = {
  zoomIn: Plus,
  zoomOut: Minus,
  rotateLeft: RotateCcw,
  rotateRight: RotateCw,
  north: Navigation2,
  fullscreen: Expand,
  geocoder: Search,
  dark: Moon,
  vegetation: TreePine,
  water: Waves,
  terrain: Mountain,
  aerial: Plane,
  globe: Globe,
  composer: MapIcon,
  draw: PenTool,
  share: Share2,
  report: Flag,
  docs: BookOpen,
  source: CodeXml,
  about: Info,
} satisfies Record<string, LucideIcon>;

/** Upload manager (uploads/). */
export const uploadIcons = {
  send: Send,
  remove: X,
  cancel: CircleStop,
  file: File,
} satisfies Record<string, LucideIcon>;

/** Notifications (notifications/): level and state of a note. */
export const noteIcons = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleX,
  running: LoaderCircle,
  interrupted: CircleSlash,
  clear: Trash2,
} satisfies Record<string, LucideIcon>;

/** View badges (board 03): state of a view, coloured by meaning. */
export const badgeIcons = {
  public: CircleCheck,
  shared: Share2,
  temporary: Link2,
  local: HardDrive,
  metadata: Info,
  issue: TriangleAlert,
  editable: LockOpen,
  restricted: Lock,
  stats: ChartColumn,
} satisfies Record<string, LucideIcon>;

/** Project browser (docs/projects.md). */
export const projectIcons = {
  search: Search,
  tools: SlidersHorizontal,
  featured: Bookmark,
  archived: Archive,
  /** The management menu of a project row (archive, feature, delete). */
  actions: Ellipsis,
  archive: Archive,
  restore: ArchiveRestore,
  unfeature: BookmarkX,
  favorite: Star,
  role: Shield,
  views: Eye,
  members: Users,
  open: ChevronRight,
} satisfies Record<string, LucideIcon>;

/** Views filter bar: search, activated views only, filters panel. */
export const filterIcons = {
  search: Search,
  activeOnly: Eye,
  filters: SlidersHorizontal,
  open: ChevronDown,
} satisfies Record<string, LucideIcon>;

/** Side panel and toolbox (board 03). */
export const panelIcons = {
  home: MapPin,
  projects: FolderOpen,
  views: Folder,
  toolbox: Settings,
  catalog: Search,
  login: CircleUser,
  language: Languages,
  spotlight: Lightbulb,
  urlMirror: Undo2,
  clearCache: FireExtinguisher,
  resetPanels: SquareStack,
  apiKey: KeyRound,
  /** Root user management. */
  users: UserCog,
  themeManager: Paintbrush,
  delete: Trash2,
  /** Views panel handle: GIS layers (people read views as map layers). */
  mainHandle: Layers,
  /** Map controls handle: a menu. */
  controlsHandle: Menu,
  notifications: Bell,
  /** Dashboard panel handle (bottom-right attached panel). */
  dashboard: PieChart,
  /** Projects tools of the toolbox (legacy `title_tools_admin_project`). */
  addProject: FolderPlus,
  externalViews: Share2,
  roleManager: Users,
  tilesReport: HeartPulse,
  inviteMember: UserPlus,
  projectSettings: Settings,
  viewsStates: ListTree,
} satisfies Record<string, LucideIcon>;

/** Views and sources tools of the toolbox (legacy `tools_project_sources_views.R`). */
export const toolIcons = {
  add: Plus,
  overlap: Crop,
  settings: Settings,
  metadata: BookOpen,
  table: Table,
  upload: Upload,
  rebuild: RefreshCw,
  restyle: Paintbrush,
} satisfies Record<string, LucideIcon>;

/** Source types, in the source picker (D-24). */
export const sourceIcons = {
  vector: Database,
  tabular: Table,
  join: TableProperties,
  external: ExternalLink,
  pmtiles: Layers,
  cog: Grid3x3,
} satisfies Record<string, LucideIcon>;

/** View action bar (board 03, from the docs). */
/** Catalog (docs/search.md): result actions, keyword chips, years, filters. */
export const catalogIcons = {
  link: ExternalLink,
  meta: Info,
  project: FolderOpen,
  activate: ToggleLeft,
  active: ToggleRight,
  keyword: Tag,
  gemet: Leaf,
  place: MapPin,
  type: File,
  years: Hourglass,
  filters: SlidersHorizontal,
  reset: RotateCcw,
} satisfies Record<string, LucideIcon>;

export const viewActionIcons = {
  zoomAll: Scan,
  meta: Info,
  metaIssues: TriangleAlert,
  legendFull: Expand,
  zoomFeatures: Binoculars,
  reset: RotateCcw,
  settings: SlidersHorizontal,
  download: CloudDownload,
  edit: Pencil,
  style: Paintbrush,
  table: Table,
  dashboard: ChartPie,
  code: FileCode,
  editCode: SquareTerminal,
  editStory: FileText,
  readStory: Play,
  upload: CloudUpload,
  import: Pin,
  share: Forward,
  home: House,
  remove: Trash2,
  removeTemp: Unlink,
} satisfies Record<string, LucideIcon>;

/** Time and playback of a view (the time widget of 4D cubes), and picking a point. */
export const playbackIcons = {
  play: Play,
  pause: Pause,
  previous: SkipBack,
  next: SkipForward,
  loop: Repeat,
  pick: Crosshair,
  more: Ellipsis,
  calendar: CalendarDays,
  close: X,
} satisfies Record<string, LucideIcon>;
