import React, { useState, useRef, useEffect } from "react";
import Icon from "./Icon";
import { STATUS_LABEL } from "../services/designTokens";
import { UNCATEGORIZED_COLOR } from "../hooks/useCategories";

/**
 * DashboardToolbar — the filter row beneath the statistics cards.
 *
 * Left:  status filter pills — All · Outdated · OK · Pinned · Error · Unknown,
 *        always all six, each with a live count.
 * Right: category dropdown (right-click a category to edit it), sort control.
 *
 * Filter and sort state live in App.jsx; the category dropdown's open/search
 * state is local UI state and lives here. (In v2.7.9 that local state was
 * referenced here but still declared in App.jsx, which crashed the dashboard
 * on render with "catDropRef is not defined".)
 */
const STATUS_FILTERS = ["all", "outdated", "up-to-date", "pinned", "error", "unknown"];

export default function DashboardToolbar({
  apps,
  C,
  categories,
  filterStatus, setFilterStatus,
  filterCat,    setFilterCat,
  sortMode,     setSortMode,
  viewMode,
  getCatColor,  getCatLabel,
  setCatPopover,
  shownCount,
}) {
  const [catDropdown, setCatDropdown] = useState(false);
  const [catSearch, setCatSearch]     = useState("");
  const catDropRef = useRef(null);

  // Close the category dropdown on outside click / Escape
  useEffect(() => {
    if (!catDropdown) return;
    const onDown = e => { if (catDropRef.current && !catDropRef.current.contains(e.target)) setCatDropdown(false); };
    const onKey  = e => { if (e.key === "Escape") setCatDropdown(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [catDropdown]);

  const countFor = s => (s === "all" ? apps.length : apps.filter(a => a.status === s).length);
  const hasUncategorized = apps.some(a => !a.category || a.category === "uncategorized");
  const allCats = [
    ...categories,
    ...(hasUncategorized ? [{ key: "uncategorized", label: "Uncategorized", color: UNCATEGORIZED_COLOR }] : []),
  ];
  const q = catSearch.trim().toLowerCase();
  const shownCats = q ? allCats.filter(c => c.label.toLowerCase().includes(q) || c.key.toLowerCase().includes(q)) : allCats;
  const pickCat = key => { setFilterCat(key); setCatDropdown(false); setCatSearch(""); };

  return (
    <div className="toolbar">
      {/* ── Status filter pills ── */}
      <div className="toolbar-group" role="group" aria-label="Filter by status">
        {STATUS_FILTERS.map(s => {
          // Every status is always shown (even at 0) so the row never shifts
          // and Pinned / Error / Unknown are always one click away.
          const n = countFor(s);
          return (
            <button type="button" key={s}
              className={`pill${filterStatus === s ? " on" : ""}`}
              aria-pressed={filterStatus === s}
              onClick={() => setFilterStatus(s)}>
              {s === "all" ? "All" : STATUS_LABEL[s]}
              <span className="pill-count">{n}</span>
            </button>
          );
        })}
      </div>

      <div className="toolbar-spacer"/>

      {typeof shownCount === "number" && shownCount !== apps.length && (
        <span style={{ fontSize: 12.5, color: C.muted, whiteSpace: "nowrap" }}>
          Showing {shownCount} of {apps.length}
        </span>
      )}

      {/* ── Category dropdown ── */}
      <div className="toolbar-group">
        <div className="cat-selector" ref={catDropRef}>
          <button type="button"
            className={`cat-selector-btn${catDropdown ? " open" : ""}${filterCat !== "all" ? " active" : ""}`}
            style={filterCat !== "all" ? { "--cat-color": getCatColor(filterCat) } : undefined}
            aria-haspopup="listbox" aria-expanded={catDropdown}
            onClick={() => { setCatDropdown(d => !d); setCatSearch(""); }}>
            {filterCat !== "all" && (
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: getCatColor(filterCat), flexShrink: 0 }}/>
            )}
            <span className="trunc">{filterCat === "all" ? "All categories" : getCatLabel(filterCat)}</span>
            <span style={{ display: "inline-flex", flexShrink: 0, transform: catDropdown ? "rotate(180deg)" : "none", transition: "transform .15s" }}>
              <Icon name="chevronDown" size={13} strokeWidth={2.5}/>
            </span>
          </button>

          {catDropdown && (
            <div className="cat-panel" role="listbox" aria-label="Categories">
              {allCats.length > 5 && (
                <input className="cat-panel-search" placeholder="Search categories…" autoFocus
                  value={catSearch} onChange={e => setCatSearch(e.target.value)}/>
              )}
              <div className="cat-panel-scroll">
                <div className={`cat-row${filterCat === "all" ? " sel" : ""}`} role="option" aria-selected={filterCat === "all"}
                  onClick={() => pickCat("all")}>
                  <span className="cat-row-dot" style={{ background: C.muted, opacity: .5 }}/>
                  All categories
                  <span className="cat-row-count">{apps.length}</span>
                </div>
                {shownCats.map(cat => {
                  const count = apps.filter(a => (a.category || "uncategorized") === cat.key).length;
                  return (
                    <div key={cat.key} role="option" aria-selected={filterCat === cat.key}
                      className={`cat-row${filterCat === cat.key ? " sel" : ""}`}
                      title={cat.key !== "uncategorized" ? "Right-click to edit this category" : undefined}
                      onContextMenu={e => {
                        e.preventDefault();
                        if (cat.key !== "uncategorized") setCatPopover(cat);
                        setCatDropdown(false);
                      }}
                      onClick={() => pickCat(cat.key)}>
                      <span className="cat-row-dot" style={{ background: cat.color }}/>
                      <span style={{ minWidth: 0 }}>{cat.label}</span>
                      {count > 0 && <span className="cat-row-count">{count}</span>}
                      {cat.key !== "uncategorized" && (
                        <button type="button" className="ic-action idle" style={{ width: 24, height: 24, marginLeft: count > 0 ? 2 : "auto" }}
                          title={`Edit ${cat.label}`} aria-label={`Edit category ${cat.label}`}
                          onClick={e => { e.stopPropagation(); setCatPopover(cat); setCatDropdown(false); }}>
                          <Icon name="edit" size={13}/>
                        </button>
                      )}
                    </div>
                  );
                })}
                {shownCats.length === 0 && <div style={{ padding: "8px 10px", fontSize: 12.5, color: C.muted }}>No categories found</div>}
              </div>
              <div className="cat-panel-footer">
                <div className="cat-row" style={{ color: C.accentText }}
                  onClick={() => { setCatPopover("new"); setCatDropdown(false); }}>
                  <Icon name="plus" size={14}/> Add category
                </div>
              </div>
            </div>
          )}
        </div>

        {filterCat !== "all" && (
          <button type="button" className="ic-action" onClick={() => setFilterCat("all")}
            title="Clear category filter" aria-label="Clear category filter">
            <Icon name="x" size={15}/>
          </button>
        )}
      </div>

      {/* ── Sort ── (the table groups by status first, then applies this order) */}
      <span className="tb-sep" aria-hidden="true"/>
      <div className="toolbar-group" role="group" aria-label="Sort order">
        {[["custom", "Custom"], ["az", "A → Z"], ["za", "Z → A"]].map(([m, l]) => (
          <button type="button" key={m} className={`sort-btn${sortMode === m ? " on" : ""}`}
            aria-pressed={sortMode === m}
            title={m === "custom"
              ? (viewMode === "compact" ? "Your own order (arrange by dragging cards in grid view)" : "Your own order — drag cards to arrange")
              : `Sort ${l}`}
            onClick={() => setSortMode(m)}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}
