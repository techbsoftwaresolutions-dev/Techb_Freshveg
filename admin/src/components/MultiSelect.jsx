import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Pick several options from one dropdown. Same look as SelectMenu (it reuses its
// styles), but every row has a tick box and the menu stays open while you tick.
//
//   <MultiSelect options={[{ value, label, depth }]} value={["id1","id2"]}
//                onChange={(ids) => …} allLabel="All categories" />
//
// variant="chip" draws the trigger as the green category chip instead of a field.
export default function MultiSelect({
  options = [],
  value = [],
  onChange,
  onToggle, // (value, nextChecked) — when set, ticking calls this instead of onChange
  summary: summaryOverride,
  allLabel = "All",
  variant = "field",
  ariaLabel,
  className = "",
  style,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState(null);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const popRef = useRef(null);
  const searchRef = useRef(null);

  const picked = useMemo(() => new Set((value || []).map(String)), [value]);
  const withSearch = options.length > 8;

  // Options may carry `parent` (the value of the row they sit under). A row with
  // children gets an open / close arrow; closing it hides everything beneath it.
  const [closed, setClosed] = useState(() => new Set());
  const { parentOf, hasKids } = useMemo(() => {
    const parents = new Map(options.map((o) => [String(o.value), o.parent != null ? String(o.parent) : null]));
    return { parentOf: parents, hasKids: new Set([...parents.values()].filter(Boolean)) };
  }, [options]);
  const toggleOpen = (key) =>
    setClosed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    // While searching, show every match whether or not its branch is closed.
    if (term) return options.filter((o) => o.label.toLowerCase().includes(term));
    const hidden = (o) => {
      for (let p = o.parent != null ? String(o.parent) : null; p; p = parentOf.get(p)) if (closed.has(p)) return true;
      return false;
    };
    return options.filter((o) => !hidden(o));
  }, [options, query, closed, parentOf]);

  const measure = () => {
    const el = buttonRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(r.width, 260), vw - 16);
    const left = Math.max(8, Math.min(r.left, vw - width - 8));
    const below = vh - r.bottom - 12;
    const above = r.top - 12;
    const flip = below < 280 && above > below;
    const room = Math.max(180, flip ? above : below);
    setPlace({
      left,
      width,
      top: flip ? undefined : r.bottom + 6,
      bottom: flip ? vh - r.top + 6 : undefined,
      maxHeight: Math.min(room, 460),
    });
  };

  useLayoutEffect(() => {
    if (open) measure();
    else setPlace(null);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    setQuery("");
    const onDown = (event) => {
      const inside = rootRef.current?.contains(event.target) || popRef.current?.contains(event.target);
      if (!inside) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onScroll = (event) => {
      if (popRef.current?.contains(event.target)) return;
      measure();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", onScroll, true);
    requestAnimationFrame(() => searchRef.current?.focus());
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", onScroll, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggle = (optionValue) => {
    const key = String(optionValue);
    if (onToggle) {
      onToggle(key, !picked.has(key));
      return;
    }
    const next = new Set(picked);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    // Keep the order of the options, not the order of clicking.
    onChange?.(options.map((o) => String(o.value)).filter((v) => next.has(v)));
  };

  const chosen = options.filter((o) => picked.has(String(o.value)));
  const summary = summaryOverride != null ? summaryOverride : !chosen.length ? allLabel : chosen.length === 1 ? chosen[0].label : `${chosen[0].label} +${chosen.length - 1}`;
  const listMax = place ? Math.max(120, place.maxHeight - (withSearch ? 100 : 52)) : 320;

  const pop =
    open && place
      ? createPortal(
          <div
            ref={popRef}
            className="select-menu-pop multi-pop"
            style={{
              position: "fixed",
              left: place.left,
              width: place.width,
              top: place.top ?? "auto",
              bottom: place.bottom ?? "auto",
              right: "auto",
              transformOrigin: place.bottom != null ? "bottom" : "top",
            }}
          >
            {withSearch ? (
              <div className="select-menu-search">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="6.5" />
                  <path d="m20 20-4-4" />
                </svg>
                <input ref={searchRef} type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…" aria-label="Search options" />
              </div>
            ) : null}
            <ul className="select-menu-list" role="listbox" aria-multiselectable="true" style={{ maxHeight: listMax }}>
              {visible.length ? (
                visible.map((option) => {
                  const on = picked.has(String(option.value));
                  const half = !on && Boolean(option.partial);
                  return (
                    <li
                      key={String(option.value)}
                      role="option"
                      aria-selected={on}
                      className={`select-menu-option multi-option${on ? " selected" : ""}`}
                      style={{ paddingLeft: 12 + Math.min(option.depth || 0, 4) * 16 }}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => toggle(option.value)}
                    >
                      {hasKids.size ? (
                        hasKids.has(String(option.value)) && !query ? (
                          <button
                            type="button"
                            className={`multi-fold${closed.has(String(option.value)) ? "" : " open"}`}
                            aria-label={`${closed.has(String(option.value)) ? "Open" : "Close"} ${option.label}`}
                            aria-expanded={!closed.has(String(option.value))}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleOpen(String(option.value));
                            }}
                          >
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="m9 6 6 6-6 6" />
                            </svg>
                          </button>
                        ) : (
                          <span className="multi-fold-gap" aria-hidden="true" />
                        )
                      ) : null}
                      <span className={`multi-check${on ? " on" : ""}${half ? " half" : ""}`} aria-hidden="true">
                        {half ? <span className="multi-dash" /> : on ? (
                          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="m5 12.5 4.5 4.5L19 7.5" />
                          </svg>
                        ) : null}
                      </span>
                      <span className="select-menu-label">{option.label}</span>
                    </li>
                  );
                })
              ) : (
                <li className="select-menu-none">Nothing matches “{query}”</li>
              )}
            </ul>
            <div className="multi-foot">
              <span>{picked.size ? `${picked.size} ticked` : allLabel}</span>
              <button type="button" className="multi-clear" disabled={!picked.size} onClick={() => onChange?.([])}>
                Clear
              </button>
              <button type="button" className="multi-done" onClick={() => setOpen(false)}>
                Done
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  if (variant === "chip") {
    return (
      <div className={`chip-expand multi-chip${open ? " open" : ""}${className ? ` ${className}` : ""}`} ref={rootRef} style={style}>
        <button
          type="button"
          ref={buttonRef}
          className="cat-chip on chip-expand-toggle"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={ariaLabel}
          onClick={() => setOpen((v) => !v)}
        >
          {summary}
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="chip-expand-arrow" style={{ transform: open ? "rotate(90deg)" : undefined }}>
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
        {pop}
      </div>
    );
  }

  return (
    <div className={`select-menu${open ? " open" : ""}${className ? ` ${className}` : ""}`} ref={rootRef} style={style}>
      <button
        type="button"
        ref={buttonRef}
        className="select-menu-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={summary !== allLabel ? "select-menu-value" : "select-menu-placeholder"}>{summary}</span>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="select-menu-chevron">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {pop}
    </div>
  );
}
