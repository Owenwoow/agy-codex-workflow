import * as Collapsible from "@radix-ui/react-collapsible";
import * as Dialog from "@radix-ui/react-dialog";
import * as ScrollArea from "@radix-ui/react-scroll-area";
import * as SelectPrimitive from "@radix-ui/react-select";
import * as SliderPrimitive from "@radix-ui/react-slider";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cva, type VariantProps } from "class-variance-authority";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { formatDuration, formatTokens, isLive, resolveSourceKind } from "../api";
import { getLang, t, type MessageKey } from "../i18n";
import { Icon, type IconName } from "../icons";
import { cn } from "../lib/utils";
import type { TokenUsage } from "../types";

export function initDocumentLang(): void {
  document.documentElement.lang = getLang() === "zh" ? "zh-CN" : "en";
}

/* ---------------- Tooltip Provider & Helper ---------------- */

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={260} skipDelayDuration={120}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

export function Tip({
  content,
  children,
  side = "bottom",
}: {
  content?: string;
  children: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
}) {
  if (!content) return <>{children}</>;
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className="radix-pop z-[9500] max-w-[260px] rounded-lg px-2.5 py-1.5 text-[11.5px] leading-snug text-[var(--fg)] select-none"
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

/* ---------------- Button (CVA) ---------------- */

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-colors duration-150 select-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        default:
          "border border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg)] hover:bg-[var(--surface-3)] hover:border-[var(--border-strong)]",
        secondary:
          "border border-transparent bg-[var(--surface-2)] text-[var(--fg-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--fg)]",
        ghost:
          "border border-transparent bg-transparent text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]",
        primary:
          "border border-transparent bg-[var(--fg)] text-[var(--bg)] hover:opacity-90 font-semibold",
        danger:
          "border border-[var(--danger)]/25 bg-[var(--danger-soft)] text-[var(--danger-text)] hover:bg-[var(--danger)] hover:text-white hover:border-[var(--danger)]",
        dangerSolid:
          "border border-transparent bg-[var(--danger)] text-white hover:opacity-90 font-semibold",
        pill:
          "rounded-full border border-[var(--border)] bg-[var(--surface-2)]/80 text-[var(--fg-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]",
      },
      size: {
        xs: "h-6 rounded-md px-2 text-[11.5px]",
        sm: "h-7 rounded-lg px-2.5 text-[12px]",
        md: "h-8 rounded-lg px-3 text-[12.5px]",
        pillXs: "h-6 rounded-full px-2.5 text-[11.5px]",
        pillSm: "h-7 rounded-full px-3 text-[12px]",
        icon: "h-7 w-7 rounded-lg p-0",
        iconXs: "h-6 w-6 rounded-md p-0",
        iconRound: "h-8 w-8 rounded-full p-0",
        iconRoundSm: "h-7 w-7 rounded-full p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "sm",
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

/* ---------------- Card & Surface Helpers ---------------- */

export function Card({
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[var(--border)] bg-[var(--surface)] transition-colors",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function ErrorBanner({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-xl border border-[var(--danger)]/25 bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger-text)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function EmptyState({
  icon,
  children,
  compact = false,
}: {
  icon?: IconName;
  children: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2.5 text-center text-[var(--fg-muted)]",
        compact ? "px-4 py-6" : "px-5 py-10",
      )}
    >
      {icon && (
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg-subtle)]">
          <Icon name={icon} size={17} />
        </span>
      )}
      <div className="text-[12.5px] leading-relaxed">{children}</div>
    </div>
  );
}

/* ---------------- Pill Badge (CVA) ---------------- */

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap leading-none",
  {
    variants: {
      tone: {
        neutral: "border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg-muted)]",
        accent: "border-[var(--accent)]/25 bg-[var(--accent-soft)] text-[var(--accent)]",
        ok: "border-[var(--ok)]/25 bg-[var(--ok-soft)] text-[var(--ok-text)]",
        warn: "border-[var(--warn)]/25 bg-[var(--warn-soft)] text-[var(--warn-text)]",
        danger: "border-[var(--danger)]/25 bg-[var(--danger-soft)] text-[var(--danger-text)]",
        purple: "border-[var(--purple)]/25 bg-[var(--purple-soft)] text-[var(--purple)]",
        teal: "border-[var(--teal)]/25 bg-[var(--teal-soft)] text-[var(--teal)]",
      },
      size: {
        sm: "h-5 px-2 text-[11px]",
        md: "h-6 px-2.5 text-[11.5px]",
      },
    },
    defaultVariants: {
      tone: "neutral",
      size: "sm",
    },
  },
);

export function Pill({
  tone,
  size,
  className,
  children,
  title,
}: VariantProps<typeof badgeVariants> & {
  className?: string;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span title={title} className={cn(badgeVariants({ tone, size }), className)}>
      {children}
    </span>
  );
}

/* ---------------- Powertools-Style Search Input ---------------- */

export function SearchInput({
  value,
  onChange,
  placeholder,
  className,
  compact = false,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-2)]/80 px-3 text-[var(--fg-subtle)] transition-colors focus-within:border-[var(--border-strong)] focus-within:bg-[var(--surface)] hover:border-[var(--border-strong)]",
        compact ? "h-7" : "h-8",
        className,
      )}
    >
      <Icon name="search" size={compact ? 12 : 13} className="text-[var(--fg-subtle)]" />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-w-0 bg-transparent text-[12.5px] text-[var(--fg)] placeholder:text-[var(--fg-subtle)] outline-none [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--fg-subtle)] hover:bg-[var(--surface-3)] hover:text-[var(--fg)] cursor-pointer"
        >
          <Icon name="x" size={11} />
        </button>
      )}
    </div>
  );
}

/* ---------------- Radix Select Dropdown (Powertools Pill Style) ---------------- */

const EMPTY_SENTINEL = "__agy_empty__";

export interface SelectOption {
  value: string;
  label: string;
  subLabel?: string;
}

export function SelectDropdown({
  value,
  onValueChange,
  options,
  placeholder,
  ariaLabel,
  shape = "pill",
  size = "sm",
  disabled = false,
  className,
}: {
  value: string;
  onValueChange: (next: string) => void;
  options: SelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  shape?: "pill" | "rect";
  size?: "xs" | "sm" | "md";
  disabled?: boolean;
  className?: string;
}) {
  const mappedValue = value === "" ? EMPTY_SENTINEL : value;
  const hasCurrent = options.some((o) => (o.value === "" ? EMPTY_SENTINEL : o.value) === mappedValue);

  return (
    <SelectPrimitive.Root
      value={hasCurrent ? mappedValue : undefined}
      disabled={disabled}
      onValueChange={(next) => onValueChange(next === EMPTY_SENTINEL ? "" : next)}
    >
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        className={cn(
          "inline-flex items-center justify-between gap-2 border border-[var(--border)] bg-[var(--surface-2)]/85 text-[var(--fg)] transition-colors outline-none cursor-pointer select-none hover:bg-[var(--surface-3)] hover:border-[var(--border-strong)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 data-[state=open]:border-[var(--border-strong)] data-[state=open]:bg-[var(--surface-3)] disabled:opacity-45 disabled:pointer-events-none min-w-0",
          shape === "pill" ? "rounded-full" : "rounded-lg",
          size === "xs"
            ? "h-7 px-2.5 text-[12px]"
            : size === "md"
              ? "h-9 px-3 text-[12.5px]"
              : "h-8 px-3 text-[12.5px]",
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate text-left">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon asChild>
          <Icon name="chevronDown" size={13} className="text-[var(--fg-subtle)] shrink-0" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={5}
          align="start"
          className="radix-pop z-[9400] max-h-[280px] min-w-[var(--radix-select-trigger-width)] max-w-[320px] overflow-hidden rounded-xl p-1 text-[var(--fg)]"
        >
          <SelectPrimitive.Viewport className="max-h-[270px] overflow-y-auto p-0.5">
            {options.map((opt) => {
              const itemVal = opt.value === "" ? EMPTY_SENTINEL : opt.value;
              return (
                <SelectPrimitive.Item
                  key={itemVal}
                  value={itemVal}
                  className="relative flex w-full cursor-pointer select-none items-center justify-between gap-2 rounded-lg py-1.5 pl-2.5 pr-7 text-[12.5px] text-[var(--fg)] outline-none data-[highlighted]:bg-[var(--surface-3)] data-[state=checked]:font-medium"
                >
                  <SelectPrimitive.ItemText>
                    <span className="block truncate">{opt.label}</span>
                  </SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="absolute right-2 inline-flex items-center text-[var(--accent)]">
                    <Icon name="check" size={13} />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              );
            })}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

/* ---------------- Radix ScrollArea (macOS-style Ultra-Slim Floating Scrollbar) ---------------- */

export function ScrollBox({
  children,
  className,
  viewportClassName,
  style,
}: {
  children: ReactNode;
  className?: string;
  viewportClassName?: string;
  style?: React.CSSProperties;
}) {
  return (
    <ScrollArea.Root className={cn("relative overflow-hidden", className)} style={style}>
      <ScrollArea.Viewport className={cn("h-full w-full rounded-[inherit]", viewportClassName)}>
        {children}
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar
        orientation="vertical"
        className="flex w-2 touch-none select-none p-[2px] transition-opacity duration-150"
      >
        <ScrollArea.Thumb className="relative flex-1 rounded-full bg-white/15 hover:bg-white/30 dark:bg-white/15 dark:hover:bg-white/30" />
      </ScrollArea.Scrollbar>
      <ScrollArea.Scrollbar
        orientation="horizontal"
        className="flex h-2 touch-none select-none flex-col p-[2px] transition-opacity duration-150"
      >
        <ScrollArea.Thumb className="relative flex-1 rounded-full bg-white/15 hover:bg-white/30" />
      </ScrollArea.Scrollbar>
      <ScrollArea.Corner />
    </ScrollArea.Root>
  );
}

/* ---------------- Toast Store ---------------- */

export interface ToastMessage {
  id: number;
  text: string;
  tone: "ok" | "err" | "info";
  closing?: boolean;
}

let toastSeq = 0;
let toastsState: ToastMessage[] = [];
const toastTimers = new Map<number, number>();
const toastRemoveTimers = new Map<number, number>();
const toastListeners = new Set<() => void>();

export function pushToast(text: string, tone: "ok" | "err" | "info" = "info", durationMs = 3000): void {
  const existing = toastsState.find((item) => item.text === text && item.tone === tone);
  const id = existing ? existing.id : ++toastSeq;
  if (existing) {
    window.clearTimeout(toastTimers.get(id));
    window.clearTimeout(toastRemoveTimers.get(id));
    toastRemoveTimers.delete(id);
    toastsState = [...toastsState.filter((item) => item.id !== id), { id, text, tone, closing: false }];
  } else {
    toastsState = [...toastsState.slice(-2), { id, text, tone, closing: false }];
  }
  toastListeners.forEach((fn) => fn());
  if (durationMs > 0) {
    const timer = window.setTimeout(() => {
      toastTimers.delete(id);
      toastsState = toastsState.map((item) => (item.id === id ? { ...item, closing: true } : item));
      toastListeners.forEach((fn) => fn());
      const rmTimer = window.setTimeout(() => {
        toastRemoveTimers.delete(id);
        toastsState = toastsState.filter((item) => item.id !== id);
        toastListeners.forEach((fn) => fn());
      }, 170);
      toastRemoveTimers.set(id, rmTimer);
    }, durationMs);
    toastTimers.set(id, timer);
  }
}

export function ToastHost() {
  const [items, setItems] = useState<ToastMessage[]>(toastsState);
  useEffect(() => {
    const fn = () => setItems([...toastsState]);
    toastListeners.add(fn);
    return () => {
      toastListeners.delete(fn);
    };
  }, []);
  if (!items.length) return null;
  return createPortal(
    <div
      className="fixed bottom-4 right-4 z-[9600] flex max-w-[340px] flex-col gap-2 pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {items.map((item) => (
        <div
          key={item.id}
          className={cn(
            "radix-pop pointer-events-auto flex items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] text-[var(--fg)] transition-all duration-150",
            item.closing ? "opacity-0 translate-y-1" : "animate-enter",
          )}
        >
          <span
            className={cn(
              "inline-flex shrink-0",
              item.tone === "ok"
                ? "text-[var(--ok)]"
                : item.tone === "err"
                  ? "text-[var(--danger)]"
                  : "text-[var(--accent)]",
            )}
          >
            <Icon
              name={item.tone === "ok" ? "checkCircle" : item.tone === "err" ? "alertCircle" : "sparkles"}
              size={14}
            />
          </span>
          <span className="leading-snug">{item.text}</span>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/* ---------------- Powertools-Style Sliding Pill Segmented Control ---------------- */

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  badge?: string | number;
  disabled?: boolean;
}

interface SegmentedProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  size?: "md" | "sm";
  shape?: "pill" | "rect";
  role?: "tablist" | "group";
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  shape = "pill",
  role = "group",
  ariaLabel,
  disabled = false,
  className,
}: SegmentedProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [thumb, setThumb] = useState<{ left: number; width: number; ready: boolean; animate: boolean }>({
    left: 0,
    width: 0,
    ready: false,
    animate: false,
  });

  const measure = useCallback(() => {
    const btn = btnRefs.current.get(value);
    if (!btn) return;
    setThumb((prev) => ({
      left: btn.offsetLeft,
      width: btn.offsetWidth,
      ready: true,
      animate: prev.ready,
    }));
  }, [value]);

  const optionsKey = options.map((o) => `${o.value}:${o.label}:${o.badge ?? ""}:${o.disabled ? 1 : 0}`).join("|");

  useLayoutEffect(() => {
    measure();
  }, [measure, optionsKey]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    btnRefs.current.forEach((btn) => ro.observe(btn));
    return () => ro.disconnect();
  }, [measure, optionsKey]);

  const isTablist = role === "tablist";

  const handleKeyDown = (e: React.KeyboardEvent, currentIdx: number) => {
    if (!isTablist || disabled) return;
    const enabledIndices = options
      .map((o, i) => (!o.disabled ? i : -1))
      .filter((i) => i >= 0);
    if (!enabledIndices.length) return;
    const pos = enabledIndices.indexOf(currentIdx);
    let targetIdx = -1;
    if (e.key === "ArrowRight") targetIdx = enabledIndices[(pos + 1) % enabledIndices.length];
    else if (e.key === "ArrowLeft") targetIdx = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length];
    else if (e.key === "Home") targetIdx = enabledIndices[0];
    else if (e.key === "End") targetIdx = enabledIndices[enabledIndices.length - 1];
    else return;
    e.preventDefault();
    const targetOpt = options[targetIdx];
    if (targetOpt) {
      btnRefs.current.get(targetOpt.value)?.focus();
      if (targetOpt.value !== value) onChange(targetOpt.value);
    }
  };

  return (
    <div
      ref={containerRef}
      role={role}
      aria-label={ariaLabel}
      className={cn(
        "relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto no-scrollbar border border-[var(--border)] bg-[var(--surface-2)]/70 p-[2.5px] select-none",
        shape === "pill" ? "rounded-full" : "rounded-lg",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-[2.5px] bottom-[2.5px] left-0 bg-[var(--surface-active)]",
          shape === "pill" ? "rounded-full" : "rounded-md",
          thumb.animate ? "transition-[transform,width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]" : "",
        )}
        style={{
          transform: `translate3d(${thumb.left}px, 0, 0)`,
          width: `${thumb.width}px`,
          opacity: thumb.ready && thumb.width > 0 ? 1 : 0,
        }}
      />
      {options.map((opt, idx) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(node) => {
              if (node) btnRefs.current.set(opt.value, node);
              else btnRefs.current.delete(opt.value);
            }}
            type="button"
            role={isTablist ? "tab" : undefined}
            tabIndex={isTablist ? (active ? 0 : -1) : undefined}
            aria-selected={isTablist ? active : undefined}
            aria-pressed={!isTablist ? active : undefined}
            disabled={disabled || opt.disabled}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            onClick={() => {
              if (!active) onChange(opt.value);
            }}
            className={cn(
              "relative z-[1] inline-flex flex-none items-center justify-center gap-1.5 whitespace-nowrap border-0 bg-transparent cursor-pointer outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 disabled:opacity-40 disabled:pointer-events-none",
              shape === "pill" ? "rounded-full" : "rounded-md",
              size === "sm" ? "h-6 px-2.5 text-[11.5px]" : "h-7 px-3 text-[12.5px]",
              active ? "text-[var(--fg)] font-medium" : "text-[var(--fg-muted)] hover:text-[var(--fg)]",
            )}
          >
            {opt.icon && <Icon name={opt.icon} size={size === "sm" ? 12 : 13} />}
            <span>{opt.label}</span>
            {opt.badge !== undefined && opt.badge !== "" && (
              <span className="inline-flex min-w-[16px] items-center justify-center rounded-full bg-white/10 px-1.5 py-[1px] text-[10px] font-medium tabular-nums text-[var(--fg-muted)]">
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- Radix Switch ---------------- */

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  errorShake?: boolean;
  ariaLabel: string;
}

export function Switch({ checked, onChange, disabled, errorShake, ariaLabel }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      onCheckedChange={onChange}
      className={cn(
        "peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent p-0.5 transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 disabled:cursor-not-allowed disabled:opacity-45",
        checked ? "bg-[var(--ok)]" : "bg-[var(--surface-3)] border-[var(--border-strong)]",
        errorShake && "animate-shake",
      )}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          "pointer-events-none block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ease-[cubic-bezier(0.32,0.72,0,1)]",
          checked ? "translate-x-4" : "translate-x-0",
        )}
      />
    </SwitchPrimitive.Root>
  );
}

/* ---------------- Radix Slider Control ---------------- */

interface SliderControlProps {
  value: number;
  min: number;
  max: number;
  unit?: string;
  disabled?: boolean;
  ariaLabel: string;
  onCommit: (next: number) => void;
}

export function SliderControl({ value, min, max, unit = "", disabled, ariaLabel, onCommit }: SliderControlProps) {
  const [draft, setDraft] = useState<number>(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = useCallback(
    (raw: number) => {
      const clamped = Math.max(min, Math.min(max, Math.round(raw)));
      setDraft(clamped);
      if (clamped !== value) onCommit(clamped);
    },
    [min, max, value, onCommit],
  );

  return (
    <div className="flex items-center gap-3">
      <SliderPrimitive.Root
        min={min}
        max={max}
        step={1}
        value={[draft]}
        disabled={disabled}
        aria-label={ariaLabel}
        onValueChange={([v]) => {
          if (typeof v === "number") setDraft(v);
        }}
        onValueCommit={([v]) => {
          if (typeof v === "number") commit(v);
        }}
        className="relative flex h-5 w-28 touch-none select-none items-center cursor-pointer disabled:opacity-45 disabled:pointer-events-none"
      >
        <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-[var(--surface-3)]">
          <SliderPrimitive.Range className="absolute h-full bg-[var(--accent)]" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb className="block h-3.5 w-3.5 rounded-full border border-white/20 bg-white shadow transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]" />
      </SliderPrimitive.Root>

      <div className="flex items-center gap-1">
        <input
          type="number"
          min={min}
          max={max}
          step={1}
          value={draft}
          disabled={disabled}
          aria-label={ariaLabel}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (!Number.isNaN(v)) setDraft(v);
          }}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          className="h-7 w-14 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 text-right font-mono text-[12px] tabular-nums text-[var(--fg)] outline-none focus:border-[var(--border-strong)] disabled:opacity-45"
        />
        {unit && <span className="font-mono text-[11px] text-[var(--fg-subtle)]">{unit}</span>}
      </div>
    </div>
  );
}

/* ---------------- Radix Collapsible Accordion ---------------- */

interface AccordionProps {
  open: boolean;
  onToggle: (next: boolean) => void;
  header: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Accordion({ open, onToggle, header, actions, children, className = "" }: AccordionProps) {
  return (
    <Collapsible.Root
      open={open}
      onOpenChange={onToggle}
      className={cn(
        "rounded-xl border border-[var(--border)] bg-[var(--surface)] transition-colors",
        open && "border-[var(--border-strong)]",
        className,
      )}
    >
      <div className="flex items-center gap-1 pr-2">
        <Collapsible.Trigger asChild>
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[var(--fg)] transition-colors hover:bg-[var(--surface-2)]/60 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40"
          >
            <Icon
              name="chevronRight"
              size={13}
              className={cn(
                "text-[var(--fg-subtle)] transition-transform duration-150",
                open && "rotate-90 text-[var(--fg-muted)]",
              )}
            />
            <div className="flex min-w-0 flex-1 items-center justify-between gap-2">{header}</div>
          </button>
        </Collapsible.Trigger>
        {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
      </div>
      <Collapsible.Content className="collapsible-content">
        <div className="border-t border-[var(--border)] px-3.5 py-3">{children}</div>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

/* ---------------- Powertools-Style Status, Provider, Effort, Token Vial ---------------- */

export function StatusPill({
  status,
  small = false,
  plain = false,
}: {
  status?: string;
  small?: boolean;
  plain?: boolean;
}) {
  const normalized =
    (["running", "queued", "cancelling", "completed", "failed", "cancelled", "interrupted"] as const).find(
      (s) => s === status,
    ) ?? "idle";
  const pulse = normalized === "running" || normalized === "cancelling";

  if (plain) {
    const colorClass =
      normalized === "completed"
        ? "text-[var(--ok-text)]"
        : normalized === "failed"
          ? "text-[var(--danger-text)]"
          : normalized === "running" || normalized === "cancelling"
            ? "text-[var(--accent)]"
            : normalized === "queued" || normalized === "interrupted"
              ? "text-[var(--warn-text)]"
              : "text-[var(--fg-muted)]";
    const dotClass =
      normalized === "completed"
        ? "bg-[var(--ok)]"
        : normalized === "failed"
          ? "bg-[var(--danger)]"
          : normalized === "running" || normalized === "cancelling"
            ? "bg-[var(--accent)] animate-pulse-ring"
            : normalized === "queued" || normalized === "interrupted"
              ? "bg-[var(--warn)]"
              : "bg-[var(--fg-subtle)]";
    return (
      <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-medium", colorClass)}>
        <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", dotClass)} />
        <span>{t(normalized as MessageKey)}</span>
      </span>
    );
  }

  const tone =
    normalized === "completed"
      ? "ok"
      : normalized === "failed"
        ? "danger"
        : normalized === "running" || normalized === "cancelling"
          ? "accent"
          : normalized === "queued" || normalized === "interrupted"
            ? "warn"
            : "neutral";

  return (
    <Pill tone={tone} size={small ? "sm" : "md"}>
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full bg-current shrink-0",
          pulse && "animate-pulse-ring",
        )}
      />
      <span>{t(normalized as MessageKey)}</span>
    </Pill>
  );
}

export function ProviderBadge({
  provider,
  providerKind,
  plain = false,
}: {
  provider?: string;
  providerKind?: string;
  plain?: boolean;
}) {
  const kind = resolveSourceKind(provider, providerKind);
  const label =
    kind === "deepseek"
      ? t("providerBadgeDeepseek")
      : kind === "relay"
        ? provider && provider !== "relay"
          ? provider
          : t("providerBadgeRelay")
        : t("providerBadgeOfficial");

  if (plain) {
    const colorClass =
      kind === "deepseek"
        ? "text-[var(--accent)]"
        : kind === "relay"
          ? "text-[var(--purple)]"
          : "text-[var(--ok-text)]";
    return <span className={cn("font-medium whitespace-nowrap", colorClass)}>{label}</span>;
  }

  if (kind === "deepseek") {
    return <Pill tone="accent">{label}</Pill>;
  }
  if (kind === "relay") {
    return <Pill tone="purple">{label}</Pill>;
  }
  return <Pill tone="ok">{label}</Pill>;
}

const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max", "ultra"];

export function EffortBars({
  effort,
  count,
  plain = false,
}: {
  effort?: string | null;
  count?: number;
  plain?: boolean;
}) {
  const level = EFFORT_LEVELS.indexOf((effort || "").toLowerCase()) + 1;
  const bars = level > 0 && (
    <span className="inline-flex items-end gap-[2px]" aria-hidden="true">
      {[1, 2, 3, 4].map((i) => (
        <i
          key={i}
          className={cn(
            "block w-[2px] rounded-full",
            i <= Math.min(4, level) ? "bg-[var(--fg-muted)]" : "bg-[var(--surface-3)]",
          )}
          style={{ height: `${3 + i * 2}px` }}
        />
      ))}
    </span>
  );
  if (plain) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-[var(--fg-muted)] whitespace-nowrap">
        <span>{effort || "default"}</span>
        {bars}
        {count !== undefined && <span className="text-[var(--fg-subtle)]">· {formatTokens(count)}</span>}
      </span>
    );
  }
  return (
    <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2 font-mono text-[11px] text-[var(--fg-muted)] whitespace-nowrap">
      <span>{effort || "default"}</span>
      {bars}
      {count !== undefined && <span className="text-[var(--fg-subtle)]">· {formatTokens(count)}</span>}
    </span>
  );
}

export function TokenVial({
  usage,
  thin = false,
}: {
  usage: Pick<TokenUsage, "input_tokens" | "cached_input_tokens" | "output_tokens">;
  thin?: boolean;
}) {
  const cached = Math.max(0, usage.cached_input_tokens || 0);
  const uncachedIn = Math.max(0, (usage.input_tokens || 0) - cached);
  const output = Math.max(0, usage.output_tokens || 0);
  const total = Math.max(1, cached + uncachedIn + output);
  const tip = `${t("tokensCached")} ${formatTokens(cached)} · ${t("tokensInput")} ${formatTokens(uncachedIn)} · ${t("tokensOutput")} ${formatTokens(output)}`;
  return (
    <div
      className={cn("flex w-full overflow-hidden rounded-full bg-[var(--surface-3)]", thin ? "h-1" : "h-1.5")}
      role="img"
      aria-label={tip}
      title={tip}
    >
      <span className="h-full bg-[var(--ok)]/80" style={{ width: `${(100 * cached) / total}%` }} />
      <span className="h-full bg-[var(--accent)]/80" style={{ width: `${(100 * uncachedIn) / total}%` }} />
      <span className="h-full bg-[var(--purple)]/80" style={{ width: `${(100 * output) / total}%` }} />
    </div>
  );
}

/* ---------------- Monotonic Live Clock ---------------- */

interface LiveClockProps {
  status?: string;
  elapsedMs?: number | null;
  durationMs?: number | null;
  observedAt: number;
  resetKey?: string;
  className?: string;
}

export function LiveClock({ status, elapsedMs, durationMs, observedAt, resetKey, className = "" }: LiveClockProps) {
  const live = isLive(status);
  const compute = useCallback(() => {
    if (!live) return durationMs ?? elapsedMs ?? null;
    const base = elapsedMs ?? 0;
    return base + Math.max(0, performance.now() - observedAt);
  }, [live, elapsedMs, durationMs, observedAt]);

  const [ms, setMs] = useState<number | null>(compute);
  const peakRef = useRef<number>(0);
  const keyRef = useRef<string | undefined>(resetKey);
  const wasLiveRef = useRef<boolean>(live);

  useEffect(() => {
    if (keyRef.current !== resetKey) {
      keyRef.current = resetKey;
      peakRef.current = 0;
      wasLiveRef.current = live;
    }
    const val = compute();
    if (!live) {
      const settled = wasLiveRef.current && peakRef.current > 0 ? Math.max(peakRef.current, val ?? 0) : val;
      wasLiveRef.current = false;
      peakRef.current = 0;
      setMs(settled);
      return;
    }
    wasLiveRef.current = true;
    const next = Math.max(peakRef.current, val ?? 0);
    peakRef.current = next;
    setMs(next);
    const id = window.setInterval(() => {
      if (document.hidden) return;
      const tick = Math.max(peakRef.current, compute() ?? 0);
      peakRef.current = tick;
      setMs(tick);
    }, 250);
    return () => window.clearInterval(id);
  }, [live, compute, resetKey]);

  return <time className={cn("font-mono tabular-nums text-[12px]", className)}>{formatDuration(ms)}</time>;
}

/* ---------------- Action Button with Idle -> Spin -> Check ---------------- */

interface ActionButtonProps {
  icon: IconName;
  label?: string;
  busyLabel?: string;
  doneLabel?: string;
  onClick: () => Promise<boolean | void> | boolean | void;
  variant?: VariantProps<typeof buttonVariants>["variant"];
  size?: VariantProps<typeof buttonVariants>["size"];
  className?: string;
  title?: string;
  disabled?: boolean;
}

export function ActionButton({
  icon,
  label,
  busyLabel,
  doneLabel,
  onClick,
  variant = "default",
  size = "xs",
  className,
  title,
  disabled,
}: ActionButtonProps) {
  const [phase, setPhase] = useState<"idle" | "busy" | "done">("idle");
  const timerRef = useRef<number | undefined>(undefined);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = async (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (phase === "busy" || disabled) return;
    window.clearTimeout(timerRef.current);
    const seq = ++seqRef.current;
    setPhase("busy");
    try {
      const [res] = await Promise.all([
        Promise.resolve(onClick()),
        new Promise((r) => window.setTimeout(r, 240)),
      ]);
      if (!mountedRef.current || seq !== seqRef.current) return;
      if (res === false) {
        setPhase("idle");
        return;
      }
      setPhase("done");
      timerRef.current = window.setTimeout(() => {
        if (mountedRef.current && seq === seqRef.current) setPhase("idle");
      }, 1150);
    } catch {
      if (mountedRef.current && seq === seqRef.current) setPhase("idle");
    }
  };

  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      title={title || label}
      aria-label={!label ? title : undefined}
      disabled={disabled || phase === "busy"}
      onClick={handleClick}
    >
      {phase === "busy" ? (
        <Icon name="loader" size={13} className="animate-spin" />
      ) : phase === "done" ? (
        <Icon name="check" size={13} className="text-[var(--ok)]" />
      ) : (
        <Icon name={icon} size={13} />
      )}
      {(label || busyLabel || doneLabel) && (
        <span>
          {phase === "busy" ? busyLabel || label : phase === "done" ? doneLabel || label : label}
        </span>
      )}
    </Button>
  );
}

/* ---------------- Radix Dialog Confirm Modal ---------------- */

export interface ConfirmState {
  title: string;
  desc: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}

export function ConfirmModal({
  state,
  onClose,
}: {
  state: ConfirmState | null;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    if (state) {
      setErrMsg("");
      setBusy(false);
    }
  }, [state]);

  const confirm = async () => {
    if (!state || busy) return;
    setBusy(true);
    setErrMsg("");
    try {
      await state.onConfirm();
      onClose();
    } catch (err) {
      setErrMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root
      open={Boolean(state)}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[9200] bg-black/60 backdrop-blur-[2px]" />
        <Dialog.Content className="radix-pop fixed left-1/2 top-1/2 z-[9201] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-2xl p-5 text-[var(--fg)] outline-none">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className={cn("inline-flex", state?.danger ? "text-[var(--danger)]" : "text-[var(--accent)]")}>
                <Icon name={state?.danger ? "alertTriangle" : "alertCircle"} size={17} />
              </span>
              <Dialog.Title className="text-[14.5px] font-semibold tracking-tight text-[var(--fg)]">
                {state?.title}
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="iconXs" disabled={busy} aria-label={t("modalClose")}>
                <Icon name="x" size={14} />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-2.5 text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
            {state?.desc}
          </Dialog.Description>
          {errMsg && (
            <ErrorBanner className="mt-3">
              <Icon name="alertCircle" size={14} />
              <span>{errMsg}</span>
            </ErrorBanner>
          )}
          <div className="mt-5 flex items-center justify-end gap-2">
            <Dialog.Close asChild>
              <Button variant="ghost" size="sm" disabled={busy}>
                {t("modalCancel")}
              </Button>
            </Dialog.Close>
            <Button
              variant={state?.danger ? "dangerSolid" : "primary"}
              size="sm"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy && <Icon name="loader" size={13} className="animate-spin" />}
              <span>{state?.confirmLabel}</span>
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ---------------- Markdown & Colorized Diff Views ---------------- */

export { MarkdownView } from "./Markdown";

export function DiffView({ diffStat }: { diffStat: string }) {
  const lines = (diffStat || "").split("\n");
  return (
    <pre className="code-pre max-h-60">
      {lines.map((line, i) => {
        if (line.startsWith("+")) {
          return (
            <div key={i} className="diff-plus">
              {line}
            </div>
          );
        }
        if (line.startsWith("-")) {
          return (
            <div key={i} className="diff-minus">
              {line}
            </div>
          );
        }
        const stat = line.match(/^(.*?)(\s+\|\s+)(.*)$/);
        if (stat) {
          const rest = stat[3];
          const chunks = rest.split(/(\++|-+)/g);
          return (
            <div key={i}>
              <span className="diff-path">{stat[1]}</span>
              <span>{stat[2]}</span>
              {chunks.map((c, j) =>
                /^\++$/.test(c) ? (
                  <span key={j} className="diff-plus">
                    {c}
                  </span>
                ) : /^-+$/.test(c) ? (
                  <span key={j} className="diff-minus">
                    {c}
                  </span>
                ) : (
                  <span key={j}>{c}</span>
                ),
              )}
            </div>
          );
        }
        return <div key={i}>{line}</div>;
      })}
    </pre>
  );
}
