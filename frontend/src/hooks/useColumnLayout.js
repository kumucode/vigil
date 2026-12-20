import { useState, useCallback } from "react";

/**
 * useColumnLayout — resizable column widths for the compact table.
 *
 * Extracted from App.jsx in v3.0 (used only by components/CompactTable.jsx).
 *
 * Percentage-based boundary-drag model: dragging the right edge of a column
 * grows/shrinks it and its right neighbour together, so the total stays 100.
 * Minimum widths are in px and enforced against the live table width.
 * The layout is stored in localStorage under "vigil-column-layout-v2".
 */
export const COL_KEYS = ["application", "category", "current", "latest", "status", "actions"];

const COL_PCT_DEFAULTS = { application: 30, category: 12, current: 12, latest: 12, status: 12, actions: 22 };
const COL_PCT_AUTOFIT  = { application: 34, category: 10, current: 12, latest: 12, status: 10, actions: 22 };
const COL_PX_MIN       = { application: 240, category: 110, current: 110, latest: 110, status: 120, actions: 260 };
const DRAG_COL_PX      = 28;
const LS_KEY           = "vigil-column-layout-v2";

function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(LS_KEY) || "null");
    if (saved && COL_KEYS.every(k => typeof saved[k] === "number" && isFinite(saved[k]) && saved[k] > 0)) return saved;
  } catch (_) {}
  return { ...COL_PCT_DEFAULTS };
}

function persist(pct) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(pct)); } catch (_) {}
}

export function useColumnLayout(wrapRef) {
  const [colPct, setColPct] = useState(loadSaved);

  const save = useCallback(pct => { setColPct(pct); persist(pct); }, []);
  const resetCols   = useCallback(() => save({ ...COL_PCT_DEFAULTS }), [save]);
  const autoFitCols = useCallback(() => save({ ...COL_PCT_AUTOFIT }), [save]);

  // minmax(0, Nfr) — a bare `Nfr` has an implicit min-content floor, which
  // let one long version string push the whole row wider than the table.
  const gridTemplate = `${DRAG_COL_PX}px ${COL_KEYS.map(k => `minmax(0,${colPct[k]}fr)`).join(" ")}`;

  /** onMouseDown handler for the divider on the right edge of column `idx`. */
  const startResize = idx => e => {
    e.preventDefault();
    e.stopPropagation();
    const el   = wrapRef.current;
    const keyL = COL_KEYS[idx];
    const keyR = COL_KEYS[idx + 1];
    if (!el || !keyR) return;

    const width     = el.getBoundingClientRect().width - DRAG_COL_PX;
    const startX    = e.clientX;
    const startL    = colPct[keyL];
    const startR    = colPct[keyR];
    const minL      = (COL_PX_MIN[keyL] / width) * 100;
    const minR      = (COL_PX_MIN[keyR] / width) * 100;
    let   latest    = null;

    const onMove = mv => {
      const dpct = ((mv.clientX - startX) / width) * 100;
      let newL = startL + dpct;
      let newR = startR - dpct;
      if (newL < minL) { newR -= (minL - newL); newL = minL; }
      if (newR < minR) { newL -= (minR - newR); newR = minR; }
      setColPct(prev => (latest = { ...prev, [keyL]: newL, [keyR]: newR }));
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      if (latest) persist(latest);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  };

  return { gridTemplate, startResize, resetCols, autoFitCols };
}
