"use client";

import { useState, useRef, useEffect, useCallback, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Search, Check, X, Plus } from "lucide-react";

export interface DropdownOption {
  value: string;
  label: string;
  sublabel?: string;
  disabled?: boolean;
}

interface SearchableDropdownProps {
  options: DropdownOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  dropdownClassName?: string;
  triggerClassName?: string;
  allowClear?: boolean;
  allowCustom?: boolean;
  size?: "sm" | "md";
  minMenuWidth?: number;
  triggerId?: string;
  onSelectComplete?: (selectedValue: string) => void;
  onTriggerKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}

export default function SearchableDropdown({
  options,
  value,
  onChange,
  placeholder = "Select an option...",
  searchPlaceholder = "Search...",
  disabled = false,
  className = "",
  dropdownClassName = "",
  triggerClassName = "",
  allowClear = false,
  allowCustom = false,
  size = "md",
  minMenuWidth = 210,
  triggerId,
  onSelectComplete,
  onTriggerKeyDown,
}: SearchableDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const estimatedMenuHeight = 290;
    const spaceBelow = viewportH - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow;

    const width = Math.max(rect.width, minMenuWidth);
    const maxAllowedWidth = Math.min(width, viewportW - 16);
    let left = rect.left;
    if (left + maxAllowedWidth > viewportW - 8) {
      left = Math.max(8, viewportW - maxAllowedWidth - 8);
    }

    if (openUpward) {
      setMenuStyle({
        position: "fixed",
        bottom: `${Math.max(8, viewportH - rect.top + 4)}px`,
        left: `${left}px`,
        width: `${maxAllowedWidth}px`,
        zIndex: 9999,
      });
    } else {
      setMenuStyle({
        position: "fixed",
        top: `${rect.bottom + 4}px`,
        left: `${left}px`,
        width: `${maxAllowedWidth}px`,
        zIndex: 9999,
      });
    }
  }, [minMenuWidth]);

  // Reposition on open, scroll (capture phase handles scrollable modals/containers), and resize
  useEffect(() => {
    if (!isOpen) return;

    const handleViewportChange = () => {
      updateMenuPosition();
    };

    window.addEventListener("scroll", handleViewportChange, true);
    window.addEventListener("resize", handleViewportChange);
    return () => {
      window.removeEventListener("scroll", handleViewportChange, true);
      window.removeEventListener("resize", handleViewportChange);
    };
  }, [isOpen, updateMenuPosition]);

  // Close dropdown on outside click (check both trigger & portal menu)
  useEffect(() => {
    if (!isOpen) return;

    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  // Focus search input cleanly when opened
  useEffect(() => {
    if (!isOpen) return;
    const frameId = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frameId);
  }, [isOpen]);

  const selectedOption = options.find((opt) => opt.value === value);
  const displayLabel = selectedOption
    ? selectedOption.label
    : allowCustom && value
      ? value
      : placeholder;
  const hasDisplayValue = Boolean(selectedOption || (allowCustom && value));

  const q = searchQuery.trim().toLowerCase();
  const filteredOptions = (() => {
    const matched = options.filter(
      (opt) =>
        !q ||
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q)) ||
        opt.value.toLowerCase().includes(q)
    );
    if (!q) return matched;
    return matched.sort((a, b) => {
      const rank = (opt: DropdownOption) => {
        const lbl = opt.label.toLowerCase();
        const prefix = lbl.split("—")[0]?.trim() || lbl;
        const sub = (opt.sublabel || "").toLowerCase();
        if (prefix === q || lbl === q || sub === q || opt.value.toLowerCase() === q) return 0;
        if (prefix.startsWith(q) || lbl.startsWith(q) || sub.startsWith(q)) return 1;
        if (prefix.includes(q)) return 2;
        if (lbl.includes(q)) return 3;
        return 4;
      };
      return rank(a) - rank(b);
    });
  })();

  const exactMatchExists = options.some(
    (opt) =>
      opt.value.toLowerCase() === q || opt.label.toLowerCase() === q
  );
  const showCustomCreate = allowCustom && searchQuery.trim().length > 0 && !exactMatchExists;

  const handleToggle = () => {
    if (disabled) return;
    if (!isOpen) {
      setSearchQuery("");
      setHighlightedIndex(0);
      updateMenuPosition();
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  const selectValue = (nextVal: string) => {
    onChange(nextVal);
    setIsOpen(false);
    if (onSelectComplete) {
      queueMicrotask(() => onSelectComplete(nextVal));
    } else {
      triggerRef.current?.focus();
    }
  };

  const sizeClasses =
    size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-xs";

  const portalMenu =
    isOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            className={`rounded-xl border border-zinc-200 bg-white shadow-2xl ring-1 ring-black/5 overflow-hidden font-sans ${dropdownClassName}`}
          >
            {/* Sticky Search Bar */}
            <div className="p-2 border-b border-zinc-100 bg-zinc-50/80">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder={searchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setHighlightedIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setIsOpen(false);
                      triggerRef.current?.focus();
                    } else if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setHighlightedIndex((prev) =>
                        filteredOptions.length === 0
                          ? 0
                          : Math.min(prev + 1, filteredOptions.length - 1)
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setHighlightedIndex((prev) => Math.max(prev - 1, 0));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      const candidate = filteredOptions[highlightedIndex];
                      if (candidate && !candidate.disabled) {
                        selectValue(candidate.value);
                      } else if (showCustomCreate) {
                        selectValue(searchQuery.trim());
                      }
                    }
                  }}
                  className="w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-7 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-[#107548] focus:outline-hidden focus:ring-1 focus:ring-emerald-500/20"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setHighlightedIndex(0);
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                    title="Clear search"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Options List */}
            <div ref={listRef} className="max-h-56 overflow-y-auto p-1 space-y-0.5">
              {showCustomCreate && (
                <button
                  type="button"
                  onClick={() => selectValue(searchQuery.trim())}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#107548] bg-emerald-50/70 hover:bg-emerald-50 transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Use &ldquo;{searchQuery.trim()}&rdquo;</span>
                </button>
              )}

              {filteredOptions.length === 0 ? (
                !showCustomCreate && (
                  <div className="py-5 text-center text-xs text-zinc-400">
                    No matching options
                  </div>
                )
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={`${opt.value}__${idx}`}
                      type="button"
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => {
                        if (!opt.disabled) selectValue(opt.value);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        opt.disabled
                          ? "opacity-45 cursor-not-allowed text-zinc-400"
                          : isSelected
                            ? "bg-emerald-50 text-[#107548] font-semibold cursor-pointer"
                            : isHighlighted
                              ? "bg-zinc-100/80 text-zinc-900 cursor-pointer"
                              : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 cursor-pointer"
                      }`}
                    >
                      <div className="flex flex-col truncate pr-2">
                        <span className="truncate">{opt.label}</span>
                        {opt.sublabel && (
                          <span className="text-[10px] text-zinc-400 font-normal truncate">
                            {opt.sublabel}
                          </span>
                        )}
                      </div>

                      {isSelected && (
                        <Check className="h-3.5 w-3.5 text-[#107548] shrink-0 ml-1" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className={`relative inline-block w-full text-xs font-sans ${className}`}>
      {/* Trigger Button */}
      <button
        id={triggerId}
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={handleToggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (!isOpen) {
              handleToggle();
            }
            return;
          }
          onTriggerKeyDown?.(e);
        }}
        className={`flex w-full items-center justify-between rounded-lg border border-zinc-200 bg-white ${sizeClasses} text-left transition-all ${
          disabled
            ? "opacity-50 cursor-not-allowed bg-zinc-50"
            : "hover:border-zinc-300 cursor-pointer"
        } ${isOpen ? "border-[#107548] ring-2 ring-emerald-500/15" : ""} ${triggerClassName}`}
      >
        <span
          className={`truncate pr-2 ${
            hasDisplayValue ? "text-zinc-900 font-medium" : "text-zinc-400"
          }`}
        >
          {displayLabel}
        </span>

        <div className="flex items-center gap-1 shrink-0 text-zinc-400">
          {allowClear && hasDisplayValue && value !== "" && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              className="p-0.5 hover:text-zinc-700 cursor-pointer rounded"
              title="Clear selection"
            >
              <X className="h-3 w-3" />
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-150 ${
              isOpen ? "rotate-180 text-[#107548]" : ""
            }`}
          />
        </div>
      </button>

      {portalMenu}
    </div>
  );
}
