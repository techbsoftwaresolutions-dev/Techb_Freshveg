import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "./Toaster";

// A dropdown drawn by the app rather than the browser. A native <select>
// opens a list the page cannot style — system font, OS highlight colour,
// and a category tree flattened into a long column of "— — Name" rows.
//
// The list is drawn in a portal with fixed positioning, so it is never
// clipped by a table, a card or a modal, and it flips upward when there is
// no room below. Options may carry a `depth` (children indent under their
// heading) and `disabled` / `group` (a non-selectable section label). Long
// lists get a search box that matches on the option or its parent's name.
//
// Keyboard: ↑/↓ to move, Enter to choose, Esc to close, and typing goes
// straight into the search box.
//
// With `onCreate`, the field itself becomes the search box and the list ends
// with "+ Add “…” as new material"; with `onRename`, each row gets a pencil.
export default function SelectMenu({
  value,
  onChange,
  options = [],
  placeholder = "Select…",
  emptyLabel, // when set, a first option that clears the value
  searchable,
  disabled = false,
  id,
  className = "",
  style,
  invalid = false,
  ariaLabel,
  onAdd, // when set, the popover opens with a small "type a name + Add" bar on top
  addPlaceholder = "Type a name…",
  onRemove, // with `removable` options: shows × on that row
  onCreate, // async (text) => value of the new option, which is then picked
  createNoun = "option", // "material" → + Add "Copper" as new material
  onRename, // async (value, label): saves an option's new name
  onDelete, // async (value): removes an option for good, after asking in the row
  multiple = false, // value is an array; rows get checkboxes and the menu stays open while ticking
  multipleLabel = (n) => `${n} selected`,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState(null);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const popRef = useRef(null);
  const listRef = useRef(null);
  const searchRef = useRef(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null); // { value, label, remove } of the row being renamed or removed
  // Adding is async; the choice it makes must go through the newest onChange.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const valueRef = useRef(value);
  valueRef.current = value;

  const combo = Boolean(onCreate);
  const withSearch = !onAdd && !combo && (searchable ?? options.filter((o) => !o.group).length > 8);

  // Each option knows its section (the nearest depth-0 option above it), so
  // a search can keep the heading a match sits under.
  const annotated = useMemo(() => {
    let section = null;
    return options.map((option, index) => {
      const depth = option.depth || 0;
      if (depth === 0) section = option;
      const next = options[index + 1];
      return {
        ...option,
        depth,
        section: depth === 0 ? null : section,
        isHeading: depth === 0 && Boolean(next && (next.depth || 0) > 0),
      };
    });
  }, [options]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    const list = term
      ? annotated.filter(
          (o) =>
            !o.group &&
            (o.label.toLowerCase().includes(term) ||
              (o.section && o.section.label.toLowerCase().includes(term)))
        )
      : annotated;
    if (combo && term && !annotated.some((o) => !o.group && o.label.trim().toLowerCase() === term)) {
      return [...list, { value: "__create__", label: query.trim(), depth: 0, isCreate: true }];
    }
    return emptyLabel && !term ? [{ value: "", label: emptyLabel, depth: 0, isEmpty: true }, ...list] : list;
  }, [annotated, query, emptyLabel, combo]);

  const picked = multiple ? (Array.isArray(value) ? value : []).map(String) : null;
  const isPicked = (o) => !o.isEmpty && !o.isCreate && (multiple ? picked.includes(String(o.value)) : String(o.value) === String(value ?? ""));
  const pickedOptions = multiple ? annotated.filter((o) => !o.group && picked.includes(String(o.value))) : [];
  const selected = multiple
    ? pickedOptions.length === 1
      ? pickedOptions[0]
      : null
    : annotated.find((o) => !o.group && String(o.value) === String(value ?? ""));
  const selectable = (o) => o && !o.disabled && !o.group;

  const measure = () => {
    const el = buttonRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(r.width, 240), vw - 16);
    const left = Math.max(8, Math.min(r.left, vw - width - 8));
    const below = vh - r.bottom - 12;
    const above = r.top - 12;
    const flip = below < 280 && above > below;
    const room = Math.max(160, flip ? above : below);
    setPlace({
      left,
      width,
      top: flip ? undefined : r.bottom + 6,
      bottom: flip ? vh - r.top + 6 : undefined,
      maxHeight: Math.min(room, 440),
    });
  };

  useLayoutEffect(() => {
    if (open) measure();
    else setPlace(null);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    setQuery("");
    setDraft("");
    setEditing(null);
    const at = annotated.findIndex((o) => !o.group && isPicked(o));
    setActive(Math.max(0, (emptyLabel ? 1 : 0) + at));
    const onDown = (event) => {
      const inside = rootRef.current?.contains(event.target) || popRef.current?.contains(event.target);
      if (!inside) setOpen(false);
    };
    const onScroll = (event) => {
      if (popRef.current?.contains(event.target)) return;
      measure();
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", onScroll, true);
    // Focus the search, or the list itself, so the keyboard works at once.
    requestAnimationFrame(() => (withSearch || onAdd || combo ? searchRef.current : listRef.current)?.focus());
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", onScroll, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Keep the highlighted row in view while arrowing through a long list.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  useEffect(() => {
    setActive(Math.max(0, visible.findIndex(selectable)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const close = () => {
    setOpen(false);
    // Next frame: while open, an add-able dropdown shows an input in place of its button.
    requestAnimationFrame(() => buttonRef.current?.focus());
  };

  const createOption = async (text) => {
    if (!text || busy) return;
    setBusy(true);
    try {
      const created = await onCreate(text);
      if (created == null) return;
      if (multiple) {
        const now = (Array.isArray(valueRef.current) ? valueRef.current : []).map(String);
        if (!now.includes(String(created))) onChangeRef.current?.([...now, String(created)]);
        setQuery("");
      } else {
        close();
        onChangeRef.current?.(created);
      }
    } catch (err) {
      toast.error(err.message || "Couldn't add this. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const saveRename = async () => {
    const text = editing?.label.trim();
    if (!text || busy) return;
    const before = options.find((o) => String(o.value) === String(editing.value));
    if (before && before.label !== text) {
      setBusy(true);
      try {
        await onRename(editing.value, text);
      } catch (err) {
        toast.error(err.message || "Couldn't rename this. Try again.");
        return;
      } finally {
        setBusy(false);
      }
    }
    setEditing(null);
    requestAnimationFrame(() => (searchRef.current || listRef.current)?.focus());
  };

  const confirmRemove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onDelete(editing.value);
    } catch (err) {
      toast.error(err.message || "Couldn't remove this. Try again.");
    } finally {
      setBusy(false);
      setEditing(null);
      requestAnimationFrame(() => (searchRef.current || listRef.current)?.focus());
    }
  };

  const choose = (option) => {
    if (!selectable(option)) return;
    if (option.isCreate) {
      createOption(option.label);
      return;
    }
    if (multiple) {
      // "All …" clears every tick; any other row toggles its own.
      if (option.isEmpty) onChange?.([]);
      else {
        const key = String(option.value);
        onChange?.(picked.includes(key) ? picked.filter((v) => v !== key) : [...picked, key]);
      }
      return;
    }
    close();
    if (String(option.value) !== String(value ?? "")) onChange?.(option.value);
  };

  const move = (step) => {
    setActive((from) => {
      let i = from;
      for (let n = 0; n < visible.length; n += 1) {
        i += step;
        if (i < 0 || i >= visible.length) return from;
        if (selectable(visible[i])) return i;
      }
      return from;
    });
  };

  const onKeyDown = (event) => {
    // Enter on a row's own button (rename, save) presses that button.
    if (event.key === "Enter" && event.target.closest("button")) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (visible[active]) choose(visible[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  const submitDraft = () => {
    const text = draft.trim();
    if (!text) return;
    close();
    onAdd?.(text);
  };

  const listMax = place ? Math.max(120, place.maxHeight - (withSearch || onAdd ? 52 : 4)) : 320;

  const pop =
    open && place
      ? createPortal(
          <div
            ref={popRef}
            className="select-menu-pop"
            onKeyDown={onKeyDown}
            style={{
              position: "fixed",
              left: place.left,
              width: place.width,
              // Always set both: an unset side falls back to the stylesheet's
              // `top: calc(100% + 6px)`, which pushes an upward-flipped menu
              // off the bottom of the screen.
              top: place.top ?? "auto",
              bottom: place.bottom ?? "auto",
              right: "auto",
              transformOrigin: place.bottom != null ? "bottom" : "top",
            }}
          >
            {onAdd ? (
              <div className="select-menu-add">
                <input
                  ref={searchRef}
                  type="text"
                  maxLength={24}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") {
                      e.preventDefault();
                      submitDraft();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      close();
                    }
                  }}
                  placeholder={addPlaceholder}
                  aria-label="New option name"
                />
                <button type="button" className="select-menu-add-btn" disabled={!draft.trim()} onMouseDown={(e) => e.preventDefault()} onClick={submitDraft}>
                  Add
                </button>
              </div>
            ) : null}
            {withSearch ? (
              <div className="select-menu-search">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="6.5" />
                  <path d="m20 20-4-4" />
                </svg>
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search…"
                  aria-label="Search options"
                />
              </div>
            ) : null}

            <ul className="select-menu-list" role="listbox" aria-multiselectable={multiple || undefined} tabIndex={-1} ref={listRef} style={{ maxHeight: listMax }}>
              {visible.length ? (
                visible.map((option, index) => {
                  if (option.group) {
                    return (
                      <li key={`g-${index}`} className="select-menu-group" role="presentation">
                        {option.label}
                      </li>
                    );
                  }
                  if (option.isCreate) {
                    return (
                      <li
                        key="create"
                        data-index={index}
                        role="option"
                        aria-selected={false}
                        className={`select-menu-option create${index === active ? " active" : ""}`}
                        onMouseEnter={() => setActive(index)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          choose(option);
                        }}
                      >
                        {busy ? "Adding…" : `+ Add "${option.label}" as new ${createNoun}`}
                      </li>
                    );
                  }
                  if (editing && !option.isEmpty && String(option.value) === String(editing.value)) {
                    if (editing.remove) {
                      return (
                        <li key={`remove-${option.value}`} className="select-menu-edit" role="presentation">
                          <span className="select-menu-label" title={option.label}>Remove “{option.label}”?</span>
                          <button type="button" className="select-menu-add-btn cancel" aria-label="No, keep it" disabled={busy} onClick={() => setEditing(null)}>
                            No
                          </button>
                          <button type="button" autoFocus className="select-menu-add-btn danger" disabled={busy} onClick={confirmRemove}>
                            {busy ? "…" : "Yes"}
                          </button>
                        </li>
                      );
                    }
                    return (
                      <li key={`edit-${option.value}`} className="select-menu-edit" role="presentation">
                        <input
                          type="text"
                          autoFocus
                          maxLength={60}
                          value={editing.label}
                          disabled={busy}
                          aria-label={`New name for ${option.label}`}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditing({ ...editing, label: e.target.value })}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === "Enter") {
                              e.preventDefault();
                              saveRename();
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              setEditing(null);
                              requestAnimationFrame(() => (searchRef.current || listRef.current)?.focus());
                            }
                          }}
                        />
                        <button type="button" className="select-menu-add-btn" disabled={busy || !editing.label.trim()} onClick={saveRename}>
                          {busy ? "Saving…" : "Save"}
                        </button>
                      </li>
                    );
                  }
                  const isSelected = isPicked(option);
                  const checked = multiple && (option.isEmpty ? picked.length === 0 : isSelected);
                  return (
                    <li
                      key={`${option.value}-${index}`}
                      data-index={index}
                      role="option"
                      aria-selected={multiple ? checked : isSelected}
                      aria-disabled={option.disabled || undefined}
                      className={[
                        "select-menu-option",
                        option.isHeading ? "heading" : "",
                        option.isEmpty ? "empty" : "",
                        option.disabled ? "disabled" : "",
                        index === active ? "active" : "",
                        isSelected ? "selected" : "",
                        multiple ? "multi" : "",
                      ].join(" ")}
                      style={{ paddingLeft: 12 + Math.min(option.depth, 4) * 16 }}
                      onMouseEnter={() => selectable(option) && setActive(index)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        choose(option);
                      }}
                    >
                      {multiple ? (
                        <span className={`select-menu-check${checked ? " on" : ""}`} aria-hidden="true">
                          {checked ? (
                            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="m5 12.5 4.5 4.5L19 7.5" />
                            </svg>
                          ) : null}
                        </span>
                      ) : null}
                      <span className="select-menu-label">
                        {query && option.section ? <span className="select-menu-path">{option.section.label} › </span> : null}
                        {option.label}
                      </span>
                      {option.hint ? <span className="select-menu-hint">{option.hint}</span> : null}
                      {onRename && !option.isEmpty ? (
                        <button
                          type="button"
                          className="select-menu-rename"
                          aria-label={`Rename ${option.label}`}
                          title="Rename"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditing({ value: option.value, label: option.label });
                          }}
                        >
                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
                          </svg>
                        </button>
                      ) : null}
                      {onDelete && !option.isEmpty ? (
                        <button
                          type="button"
                          className="select-menu-rename delete"
                          aria-label={`Remove ${option.label}`}
                          title="Remove"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditing({ value: option.value, label: option.label, remove: true });
                          }}
                        >
                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
                          </svg>
                        </button>
                      ) : null}
                      {option.removable && onRemove ? (
                        <button
                          type="button"
                          className="select-menu-remove"
                          aria-label={`Remove ${option.label}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemove(option.value);
                          }}
                        >
                          ×
                        </button>
                      ) : null}
                      {isSelected && !multiple ? (
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m5 12.5 4.5 4.5L19 7.5" />
                        </svg>
                      ) : null}
                    </li>
                  );
                })
              ) : (
                <li className="select-menu-none">Nothing matches “{query}”</li>
              )}
              {combo && !query.trim() ? (
                <li className="select-menu-create-hint" role="presentation">Type to search or add a new {createNoun}</li>
              ) : null}
            </ul>
          </div>,
          document.body
        )
      : null;

  return (
    <div
      className={`select-menu${open ? " open" : ""}${className ? ` ${className}` : ""}`}
      ref={rootRef}
      style={style}
    >
      {open && combo ? (
        <div className="select-menu-button editing" ref={buttonRef}>
          <input
            ref={searchRef}
            id={id}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-label={ariaLabel || `Search or add ${createNoun}`}
            autoComplete="off"
            maxLength={60}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={selected?.label || `Type to search or add ${createNoun}`}
          />
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="select-menu-chevron" onMouseDown={(e) => e.preventDefault()} onClick={close}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </div>
      ) : (
      <button
        type="button"
        id={id}
        ref={buttonRef}
        className="select-menu-button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className={selected || pickedOptions.length > 1 ? "select-menu-value" : "select-menu-placeholder"}>
          {selected ? (
            <>
              {selected.section ? <span className="select-menu-path">{selected.section.label} › </span> : null}
              {selected.label}
            </>
          ) : multiple && pickedOptions.length > 1 ? (
            multipleLabel(pickedOptions.length)
          ) : (multiple ? pickedOptions.length === 0 : value === "") && emptyLabel ? (
            emptyLabel
          ) : (
            placeholder
          )}
        </span>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="select-menu-chevron">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      )}
      {pop}
    </div>
  );
}
