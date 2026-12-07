"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Lock } from "lucide-react";

export interface ThemedSelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  locked?: boolean;
  disabled?: boolean;
}

interface ThemedSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ThemedSelectOption[];
  placeholder?: string;
  icon?: ReactNode;
  size?: "xs" | "sm" | "md";
  variant?: "pill" | "rounded";
  placement?: "auto" | "top" | "bottom";
  align?: "left" | "right";
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  className?: string;
  menuClassName?: string;
}

interface MenuPosition {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxHeight: number;
}

export function ThemedSelect({
  value,
  onChange,
  options,
  placeholder = "请选择",
  icon,
  size = "sm",
  variant = "pill",
  placement = "auto",
  align = "left",
  ariaLabel,
  title,
  disabled = false,
  className = "",
  menuClassName = "",
}: ThemedSelectProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const updatePosition = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect || typeof window === "undefined") return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const spaceBelow = vh - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUp =
      placement === "top" ||
      (placement === "auto" && spaceBelow < 220 && spaceAbove > spaceBelow);

    const minWidth = Math.max(rect.width, 132);
    const estimatedW = Math.min(280, Math.max(minWidth, rect.width));
    let left = align === "right" ? rect.right - estimatedW : rect.left;
    left = Math.max(8, Math.min(left, vw - estimatedW - 8));

    if (openUp) {
      setMenuPos({
        bottom: vh - rect.top + 6,
        left,
        minWidth,
        maxHeight: Math.max(120, Math.min(260, spaceAbove)),
      });
    } else {
      setMenuPos({
        top: rect.bottom + 6,
        left,
        minWidth,
        maxHeight: Math.max(120, Math.min(260, spaceBelow)),
      });
    }
  }, [placement, align]);

  useEffect(() => {
    if (!open) {
      setMenuPos(null);
      return;
    }
    updatePosition();
    const curIdx = options.findIndex((o) => o.value === value);
    setHighlightedIdx(curIdx >= 0 ? curIdx : 0);

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onResizeOrScroll = () => updatePosition();

    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
    };
  }, [open, options, value, updatePosition]);

  function handleSelect(opt: ThemedSelectOption) {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (highlightedIdx >= 0 && options[highlightedIdx]) {
        handleSelect(options[highlightedIdx]);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightedIdx((prev) => {
        for (let step = 1; step <= options.length; step++) {
          const next = (prev + step) % options.length;
          if (!options[next]?.disabled) return next;
        }
        return prev;
      });
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightedIdx((prev) => {
        for (let step = 1; step <= options.length; step++) {
          const next = (prev - step + options.length) % options.length;
          if (!options[next]?.disabled) return next;
        }
        return prev;
      });
    }
  }

  const sizeCls =
    size === "xs"
      ? "h-7 px-2.5 text-[11px] gap-1.5"
      : size === "md"
        ? "h-9 px-3.5 text-xs gap-2"
        : "h-8 px-3 text-xs gap-1.5";
  const radiusCls = variant === "rounded" ? "rounded-xl" : "rounded-full";

  const portalMenu =
    open && menuPos && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: "fixed",
              top: menuPos.top,
              bottom: menuPos.bottom,
              left: menuPos.left,
              minWidth: menuPos.minWidth,
              maxHeight: menuPos.maxHeight,
              zIndex: 90,
            }}
            className={`mc-select-popover overflow-y-auto rounded-2xl p-1.5 ${
              menuClassName || "max-w-[280px]"
            }`}
          >
            {options.length === 0 ? (
              <div className="px-3 py-2 text-center text-[11px] text-[var(--mc-ink-muted)]">
                暂无可选项
              </div>
            ) : (
              options.map((opt, idx) => {
                const selected = opt.value === value;
                const highlighted = idx === highlightedIdx;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    disabled={opt.disabled}
                    data-selected={selected ? "true" : "false"}
                    data-highlighted={highlighted ? "true" : "false"}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() => handleSelect(opt)}
                    className="mc-select-option flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 text-left text-xs disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate">{opt.label}</span>
                        {opt.badge && (
                          <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-600">
                            {opt.badge}
                          </span>
                        )}
                        {opt.locked && (
                          <Lock className="h-2.5 w-2.5 shrink-0 text-amber-500" />
                        )}
                      </div>
                      {opt.description && (
                        <div className="mt-0.5 line-clamp-1 text-[10px] font-normal text-[var(--mc-ink-muted)]">
                          {opt.description}
                        </div>
                      )}
                    </div>
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                      {selected && <Check className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div className={`relative inline-block ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        title={title}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-open={open ? "true" : "false"}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
        onKeyDown={handleKeyDown}
        className={`mc-select-trigger inline-flex w-full cursor-pointer items-center justify-between font-medium disabled:cursor-not-allowed disabled:opacity-45 ${sizeCls} ${radiusCls}`}
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {icon && (
            <span className="shrink-0 text-[var(--mc-ink-muted)]">{icon}</span>
          )}
          <span className="truncate">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && (
            <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-600">
              {selectedOption.badge}
            </span>
          )}
          {selectedOption?.locked && (
            <Lock className="h-2.5 w-2.5 shrink-0 text-amber-500" />
          )}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--mc-ink-muted)] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {portalMenu}
    </div>
  );
}
