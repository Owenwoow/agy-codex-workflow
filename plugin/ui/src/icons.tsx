import type { CSSProperties } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Copy,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileDiff,
  FileText,
  FolderGit2,
  Gauge,
  GitBranch,
  GitCommitHorizontal,
  Globe,
  History,
  Layers,
  LayoutDashboard,
  List,
  Loader2,
  MessageSquare,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquareTerminal,
  Terminal,
  Trash2,
  Waypoints,
  Wrench,
  X,
  XCircle,
  Zap,
  type LucideIcon,
} from "lucide-react";

const ICON_MAP = {
  activity: Activity,
  alertCircle: AlertCircle,
  alertTriangle: AlertTriangle,
  arrowRight: ArrowRight,
  arrowUpRight: ArrowUpRight,
  bookOpen: BookOpen,
  check: Check,
  checkCircle: CheckCircle2,
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  circle: Circle,
  clock: Clock,
  copy: Copy,
  cpu: Cpu,
  download: Download,
  eye: Eye,
  eyeOff: EyeOff,
  fileCode: FileCode2,
  fileDiff: FileDiff,
  fileText: FileText,
  folderGit: FolderGit2,
  gauge: Gauge,
  gitBranch: GitBranch,
  gitCommit: GitCommitHorizontal,
  globe: Globe,
  history: History,
  layers: Layers,
  dashboard: LayoutDashboard,
  list: List,
  loader: Loader2,
  message: MessageSquare,
  pause: Pause,
  pencil: Pencil,
  pin: Pin,
  play: Play,
  plus: Plus,
  radio: Radio,
  refresh: RefreshCw,
  reset: RotateCcw,
  search: Search,
  server: Server,
  shieldCheck: ShieldCheck,
  sliders: SlidersHorizontal,
  sparkles: Sparkles,
  stop: Square,
  squareTerminal: SquareTerminal,
  terminal: Terminal,
  trash: Trash2,
  waypoints: Waypoints,
  wrench: Wrench,
  x: X,
  xCircle: XCircle,
  zap: Zap,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICON_MAP;

interface IconProps {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
}

export function Icon({ name, size = 14, strokeWidth = 1.75, className = "", style }: IconProps) {
  const Comp = ICON_MAP[name];
  return <Comp size={size} strokeWidth={strokeWidth} className={`shrink-0 ${className}`.trim()} style={style} aria-hidden="true" />;
}

/** Powertools-style understated soft-tinted square header badge */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-lg border border-[var(--accent)]/20 bg-[var(--accent-soft)] text-[var(--accent)]"
      style={{ width: size, height: size }}
    >
      <SquareTerminal size={Math.round(size * 0.56)} strokeWidth={1.85} />
    </span>
  );
}

export function stepKindIconName(kind?: string): IconName {
  switch (kind) {
    case "readFile":
    case "read_file":
    case "read":
      return "bookOpen";
    case "list":
    case "list_files":
    case "listDirectory":
      return "list";
    case "search":
    case "search_files":
    case "webSearch":
      return "search";
    case "fileChange":
      return "fileCode";
    case "commandExecution":
      return "terminal";
    case "agentMessage":
      return "message";
    case "plan":
    case "reasoning":
    default:
      return "sparkles";
  }
}
