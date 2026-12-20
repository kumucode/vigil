import React, { useState, useRef, useEffect, useId } from "react";
import Icon from "./Icon";

/**
 * DropdownMenu — button + popover menu used in the topbar.
 *
 * Replaces components/BackupMenu.jsx (v2.7), generalised in v3.0 so the
 * "Import / Export" menu and the account menu share one implementation.
 *
 *   <DropdownMenu
 *     label="Import / Export" icon="database"      // trigger content
 *     title="Tooltip"  ariaLabel="…"
 *     triggerClass="tb-btn tb-collapse"            // extra classes
 *     header={<>Signed in as <strong>admin</strong></>}   // optional
 *     items={[
 *       { icon:"upload", label:"Import…", hint:"…", onSelect:fn },
 *       "sep",
 *       { icon:"logout", label:"Sign out", onSelect:fn, danger:true },
 *     ]}/>
 *
 * Closes on outside click, Escape, or item selection. Arrow keys move
 * between items; focus returns to the trigger on close.
 */
export default function DropdownMenu({
  label, icon, trigger, title, ariaLabel,
  triggerClass = "tb-btn", labelClass = "tb-label tb-label-opt",
  caret = true, header, items,
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const btnRef  = useRef(null);
  const menuId  = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = e => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const onKey  = e => {
      if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btnRef.current?.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const els = [...(wrapRef.current?.querySelectorAll("[role=menuitem]") || [])];
      if (!els.length) return;
      e.preventDefault();
      const i = els.indexOf(document.activeElement);
      const next = e.key === "ArrowDown" ? (i + 1) % els.length : (i - 1 + els.length) % els.length;
      els[next].focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="menu-wrap">
      <button ref={btnRef} type="button" className={triggerClass}
        onClick={() => setOpen(o => !o)}
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel || (typeof label === "string" ? label : undefined)} title={title}>
        {trigger || (icon && <Icon name={icon} size={16}/>)}
        {label && <span className={labelClass}>{label}</span>}
        {caret && (
          <span className={`${labelClass} menu-caret${open ? " open" : ""}`}>
            <Icon name="chevronDown" size={13} strokeWidth={2.5}/>
          </span>
        )}
      </button>

      {open && (
        <div className="menu" role="menu" id={menuId}>
          {header && <><div className="menu-head">{header}</div><div className="menu-sep"/></>}
          {items.map((it, i) => it === "sep"
            ? <div key={`sep-${i}`} className="menu-sep" role="separator"/>
            : (
              <button key={it.label} type="button" role="menuitem"
                className={`menu-item${it.danger ? " danger" : ""}`}
                onClick={() => { setOpen(false); it.onSelect(); }}>
                {it.icon && <span className="menu-item-ico"><Icon name={it.icon} size={16}/></span>}
                <span className="menu-item-body">
                  <span className="menu-item-label">{it.label}</span>
                  {it.hint && <span className="menu-item-hint">{it.hint}</span>}
                </span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
