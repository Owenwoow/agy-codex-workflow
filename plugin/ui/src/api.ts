import {
  applyDocumentTheme,
  applyHostStyleVariables,
  type App,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import { unknown as unknownResult } from "zod/v4-mini";
import { t } from "./i18n";
import type { CallView, QuotaWindow, TelemetryRecord } from "./types";

let hostThemeLocked = false;

export function applyThemeFromContext(ctx: McpUiHostContext | undefined): void {
  if (!ctx) return;
  if (ctx.theme) {
    hostThemeLocked = true;
    applyDocumentTheme(ctx.theme);
    document.documentElement.dataset.theme = ctx.theme;
    document.documentElement.classList.toggle("dark", ctx.theme === "dark");
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
  requestAnimationFrame(() => {
    document.documentElement.dataset.ready = "1";
  });
}

let mediaListenerBound = false;
export function initFallbackTheme(): void {
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  if (!document.documentElement.dataset.theme) {
    const mode = mq?.matches === false ? "light" : "dark";
    document.documentElement.dataset.theme = mode;
    document.documentElement.classList.toggle("dark", mode === "dark");
  } else {
    document.documentElement.classList.toggle("dark", document.documentElement.dataset.theme === "dark");
  }
  if (mq && !mediaListenerBound) {
    mediaListenerBound = true;
    mq.addEventListener?.("change", (ev) => {
      if (!hostThemeLocked) {
        const mode = ev.matches ? "dark" : "light";
        document.documentElement.dataset.theme = mode;
        document.documentElement.classList.toggle("dark", mode === "dark");
      }
    });
  }
}

export function extractStructuredPayload<T = Record<string, unknown>>(toolResult: unknown): T | null {
  if (!toolResult || typeof toolResult !== "object") return null;
  const res = toolResult as {
    structuredContent?: unknown;
    content?: Array<{ type?: string; text?: string }>;
  };
  if (res.structuredContent && typeof res.structuredContent === "object") {
    return res.structuredContent as T;
  }
  const textBlock = Array.isArray(res.content)
    ? res.content.find((item) => item?.type === "text" && typeof item.text === "string")
    : null;
  if (!textBlock?.text) return null;
  const braceIdx = textBlock.text.indexOf("{");
  if (braceIdx === -1) return null;
  try {
    return JSON.parse(textBlock.text.slice(braceIdx)) as T;
  } catch {
    return null;
  }
}

export async function callTool<T>(
  app: App,
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const result = await app.callServerTool({ name, arguments: args });
  if (result.isError) {
    const text = result.content?.find((b) => b.type === "text")?.text;
    throw new Error(text || t("requestFailed"));
  }
  const data = extractStructuredPayload<T>(result);
  if (data == null) throw new Error(t("requestFailed"));
  return data;
}

export function isLive(status?: string): boolean {
  return status === "running" || status === "queued" || status === "cancelling";
}

export function formatDuration(ms?: number | null): string {
  if (ms === undefined || ms === null || Number.isNaN(ms)) return "—";
  const clamped = Math.max(0, ms);
  if (clamped < 1000) return `${Math.round(clamped)}ms`;
  if (clamped < 59_950) return `${(clamped / 1000).toFixed(1)}s`;
  const totalSec = Math.round(clamped / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function formatTokens(n?: number | null): string {
  if (n === undefined || n === null || Number.isNaN(n)) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1)}K`;
  return Number(n).toLocaleString();
}

export function formatClockTime(timestamp?: string | null): string {
  if (!timestamp) return "—";
  return timestamp.match(/T(\d\d:\d\d:\d\d)/)?.[1] || timestamp;
}

export function formatShortDateTime(timestamp?: string | null): string {
  if (!timestamp) return "—";
  const m = timestamp.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/);
  if (m) return `${m[2]}-${m[3]} ${m[4]}`;
  return timestamp;
}

export function formatResetLabel(resetsAt?: number | null): string {
  if (!resetsAt) return "";
  const totalMin = Math.max(0, Math.ceil((resetsAt - Math.floor(Date.now() / 1000)) / 60));
  const hours = Math.floor(totalMin / 60);
  const minutes = totalMin % 60;
  const time = hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours}h ${minutes}m`;
  return t("quotaResetIn", { time });
}

export function describeQuotaWindow(
  win: QuotaWindow,
  fallbackSlot: "primary" | "secondary",
): { label: string; isLongWindow: boolean } {
  const mins = Number(win.window_minutes) || 0;
  if (mins === 300) return { label: t("quota5h"), isLongWindow: false };
  if (mins === 10080) return { label: t("quotaWeekly"), isLongWindow: true };
  if (mins > 0) {
    const isLongWindow = mins >= 1440;
    if (mins >= 1440 && mins % 1440 === 0) {
      return { label: t("quotaWindowDays", { n: mins / 1440 }), isLongWindow };
    }
    if (mins >= 60 && mins % 60 === 0) {
      return { label: t("quotaWindowHours", { n: mins / 60 }), isLongWindow };
    }
    return { label: t("quotaWindowMins", { n: mins }), isLongWindow };
  }
  return fallbackSlot === "secondary"
    ? { label: t("quotaWeekly"), isLongWindow: true }
    : { label: t("quota5h"), isLongWindow: false };
}

export function resolveRecordProject(rec: { project?: string | null; cwd?: string | null }): string {
  const explicit = (rec.project || "").trim();
  if (explicit) return explicit;
  const raw = (rec.cwd || "").replaceAll("\\", "/").replace(/\/+$/, "");
  if (!raw) return "";
  const base = raw.split("/").pop() || "";
  return base && !base.startsWith("codex-mcp-ask-") ? base : "";
}

export function resolveSourceKind(provider?: string, providerKind?: string): "official" | "deepseek" | "relay" {
  if (providerKind === "deepseek" || provider === "deepseek") return "deepseek";
  if (providerKind === "relay" || (provider && provider !== "codex")) return "relay";
  return "official";
}

export function makeLogicalSessionKey(rec: {
  project?: string | null;
  cwd?: string | null;
  session_key?: string | null;
}): string | null {
  const sk = (rec.session_key || "").trim();
  if (!sk) return null;
  const proj = resolveRecordProject(rec) || "_";
  return `sess:${proj}:${sk}`;
}

export function buildThreadToSessionMap(records: TelemetryRecord[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const rec of records) {
    const tid = (rec.thread_id || "").trim();
    const skKey = makeLogicalSessionKey(rec);
    if (tid && skKey && !map.has(tid)) {
      map.set(tid, skKey);
    }
  }
  return map;
}

export function resolveLogicalSessionId(rec: TelemetryRecord, threadToSessionMap: Map<string, string>): string {
  const skKey = makeLogicalSessionKey(rec);
  if (skKey) return skKey;
  const tid = (rec.thread_id || "").trim();
  if (tid) return threadToSessionMap.get(tid) || `thread:${tid}`;
  return `call:${rec.call_id}`;
}

function cleanMarkdownTitleLine(line: string): string {
  return line
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^>\s+/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\*\*(.+)\*\*$/, "$1")
    .replace(/^__(.+)__$/, "$1")
    .trim();
}

export function callTitle(r: CallView): string {
  const lines = (r.prompt || r.prompt_preview || "")
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^[-*_]{3,}$/.test(line));
  if (!lines.length) return t("taskTitle");
  if (lines[0] === "[Orchestrated Task Brief]") {
    const legacyTitle =
      lines
        .slice(1)
        .find((s) => /(?:任务标题|任务名称|标题|title)\s*[:：]/i.test(s))
        ?.replace(/^.*?[:：]\s*/, "") || lines[1]?.replace(/^[-*]\s*/, "");
    return cleanMarkdownTitleLine(legacyTitle || "") || t("taskTitle");
  }
  return cleanMarkdownTitleLine(lines[0]) || t("taskTitle");
}

export function splitFilePath(fullPath: string): { dir: string; name: string } {
  const normalized = fullPath.replaceAll("\\", "/");
  const idx = normalized.lastIndexOf("/");
  if (idx === -1) return { dir: "", name: normalized };
  return { dir: normalized.slice(0, idx + 1), name: normalized.slice(idx + 1) };
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Embedded sandboxed frames may restrict Clipboard API.
  }
  const focused = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;opacity:0;pointer-events:none;left:-9999px";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}

export function resolveFileUri(cwd: string, relPath: string): { uri: string; path: string } | null {
  const slash = (value: string) => value.replaceAll("\\", "/");
  const absolute = /^(?:[a-z]:\/|\/)/i;
  const file = slash(relPath);
  const full = absolute.test(file) ? file : `${slash(cwd).replace(/\/$/, "")}/${file}`;
  if (!absolute.test(file) && !absolute.test(slash(cwd))) return null;
  const drive = /^[a-z]:\//i.test(full);
  const unc = full.startsWith("//");
  const encoded = full
    .split("/")
    .map((part, i) => (drive && i === 0 ? part : encodeURIComponent(part)))
    .join("/");
  try {
    const url = new URL(`file:${drive ? "///" : unc ? "" : "//"}${encoded}`);
    const path = decodeURIComponent(url.pathname);
    return {
      uri: url.href,
      path: drive
        ? path.slice(1).replaceAll("/", "\\")
        : unc
          ? `\\\\${url.host}${path.replaceAll("/", "\\")}`
          : path,
    };
  } catch {
    return null;
  }
}

const auxPaneResult = unknownResult();
let activeUiApp: App | null = null;

export function registerUiApp(app: App): void {
  activeUiApp = app;
}

export async function openExternalLink(
  url: string,
  app?: App | null,
): Promise<{ opened: boolean; copied: boolean }> {
  const targetApp = app ?? activeUiApp;
  if (targetApp && /^https?:\/\//i.test(url)) {
    try {
      const caps = targetApp.getHostCapabilities();
      if (caps?.openLinks) {
        const res = await targetApp.openLink({ url });
        if (!res?.isError) return { opened: true, copied: false };
      }
    } catch {
      // Fallback below
    }
  }
  try {
    const win = window.open(url, "_blank", "noopener,noreferrer");
    if (win) return { opened: true, copied: false };
  } catch {
    // Fallback to clipboard copy
  }
  const copied = await copyText(url);
  return { opened: false, copied };
}

export async function openFileLink(
  href: string,
  cwd?: string,
  app?: App | null,
): Promise<{ opened: boolean; copied: boolean; displayPath: string }> {
  const targetApp = app ?? activeUiApp;
  let cleaned = href.trim();
  // Strip line anchor (#L12-L34) for file opening
  const hashIdx = cleaned.indexOf("#");
  if (hashIdx !== -1) cleaned = cleaned.slice(0, hashIdx);

  if (/^file:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      const rawPath = decodeURIComponent(parsed.pathname);
      cleaned = /^\/[a-zA-Z]:\//.test(rawPath) ? rawPath.slice(1) : rawPath;
    } catch {
      // Keep original string
    }
  }
  if (targetApp) {
    return openFileInAuxPane(targetApp, cwd || "", cleaned);
  }
  const copied = await copyText(cleaned);
  return { opened: false, copied, displayPath: cleaned };
}

export async function openFileInAuxPane(
  app: App,
  cwd: string,
  relPath: string,
): Promise<{ opened: boolean; copied: boolean; displayPath: string }> {
  const file = resolveFileUri(cwd, relPath);
  if (file) {
    try {
      const request = {
        method: "com.google.antigravity/toggle-aux-pane",
        params: { tabType: "fileView", uri: file.uri },
      };
      const result = await app.request(
        request as unknown as Parameters<App["request"]>[0],
        auxPaneResult,
        { timeout: 2500 },
      );
      if (
        result &&
        typeof result === "object" &&
        (("success" in result && (result as { success?: unknown }).success === false) ||
          ("isError" in result && (result as { isError?: unknown }).isError === true))
      ) {
        throw new Error("File view unavailable");
      }
      return { opened: true, copied: false, displayPath: file.path };
    } catch {
      // Fallback to copying path
    }
  }
  const displayPath = file?.path || relPath;
  const copied = await copyText(displayPath);
  return { opened: false, copied, displayPath };
}

export async function downloadJsonFile(
  app: App,
  filename: string,
  content: string,
): Promise<"downloaded" | "copied" | "cancelled" | "failed"> {
  const hostCaps = app.getHostCapabilities();
  if (hostCaps?.downloadFile) {
    try {
      const { isError } = await app.downloadFile({
        contents: [
          {
            type: "resource",
            resource: {
              uri: `file:///${filename}`,
              mimeType: "application/json",
              text: content,
            },
          },
        ],
      });
      return isError ? "cancelled" : "downloaded";
    } catch {
      return "failed";
    }
  }
  const copied = await copyText(content);
  return copied ? "copied" : "failed";
}
