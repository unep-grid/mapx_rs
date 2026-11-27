// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Interface glyphs by MapX role (board 03). MapX uses Font Awesome 4.7
 * metaphors; MapX 2.0 draws them with lucide (D-15). Components name icons
 * by role, never by lucide name, so the set can change in one place.
 */
import {
  Archive,
  Bookmark,
  ChevronRight,
  Shield,
  Star,
  Users,
  BookOpen,
  Crop,
  Layers,
  Menu,
  ChevronDown,
  Eye,
  Binoculars,
  ChartColumn,
  ChartPie,
  CircleCheck,
  CircleUser,
  CloudDownload,
  CloudUpload,
  CodeXml,
  Expand,
  FileCode,
  FileText,
  FireExtinguisher,
  Flag,
  Folder,
  FolderOpen,
  FolderPlus,
  Forward,
  Globe,
  HeartPulse,
  House,
  Info,
  KeyRound,
  Languages,
  Lightbulb,
  ListTree,
  Lock,
  LockOpen,
  type LucideIcon,
  Map as MapIcon,
  MapPin,
  Minus,
  Moon,
  Mountain,
  Navigation2,
  Paintbrush,
  PenTool,
  Pencil,
  Pin,
  Plane,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scan,
  Search,
  Settings,
  Share2,
  SlidersHorizontal,
  SquareStack,
  SquareTerminal,
  Table,
  Upload,
  Trash2,
  TreePine,
  TriangleAlert,
  Undo2,
  UserPlus,
  Unlink,
  Waves,
  Bell,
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

/** View badges (board 03): state of a view, coloured by meaning. */
export const badgeIcons = {
  public: CircleCheck,
  shared: Share2,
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
  themeManager: Paintbrush,
  delete: Trash2,
  /** Views panel handle: GIS layers (people read views as map layers). */
  mainHandle: Layers,
  /** Map controls handle: a menu. */
  controlsHandle: Menu,
  notifications: Bell,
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

/** View action bar (board 03, from the docs). */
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
