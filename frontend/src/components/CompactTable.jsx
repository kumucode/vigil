import React, { useRef } from "react";
import ApplicationCard from "./ApplicationCard";
import { useColumnLayout } from "../hooks/useColumnLayout";

/**
 * CompactTable — dense table view of the tracked apps.
 * Extracted from App.jsx in v3.0 (header + resize logic used to be inline).
 *
 *   apps            already filtered + sorted list
 *   C               theme tokens
 *   getRowProps(app)→ { updating, actions, menuProps } for <ApplicationCard compact>
 *
 * Columns are resizable by dragging the divider between two headers
 * (hooks/useColumnLayout.js). Below ~1040px the table scrolls horizontally
 * inside its own frame instead of squeezing cells until text clips.
 */
const HEADERS = [
  { key: "application", label: "Application", cls: "" },
  { key: "category",    label: "Category",    cls: " ct-th-cat" },
  { key: "current",     label: "Current",     cls: " ct-th-ver" },
  { key: "latest",      label: "Latest",      cls: " ct-th-ver" },
  { key: "status",      label: "Status",      cls: " ct-th-status" },
];

export default function CompactTable({ apps, C, getCatColor, getCatLabel, getRowProps }) {
  const wrapRef = useRef(null);
  const { gridTemplate, startResize, resetCols, autoFitCols } = useColumnLayout(wrapRef);

  return (
    <div className="ct-wrap">
      <div className="ct-scroll">
        <div className="ct-grid" ref={wrapRef} role="table" aria-label="Tracked applications">
          <div className="ct-head" role="row" style={{ gridTemplateColumns: gridTemplate }}>
            <div aria-hidden="true"/>
            {HEADERS.map((h, idx) => (
              <div key={h.key} className={`ct-th${h.cls}`} role="columnheader">
                <span>{h.label}</span>
                <div className="ct-resize" onMouseDown={startResize(idx)} title="Drag to resize column"/>
              </div>
            ))}
            <div className="ct-th ct-th-actions" role="columnheader">
              <button type="button" className="text-btn" onClick={autoFitCols} title="Auto-adjust column widths">Auto-fit</button>
              <button type="button" className="text-btn" onClick={resetCols} title="Reset column widths to default">Reset</button>
              <span style={{ marginLeft: 6 }}>Actions</span>
            </div>
          </div>

          {apps.map(app => (
            <ApplicationCard
              key={app.id}
              app={app}
              C={C}
              compact
              gtc={gridTemplate}
              getCatColor={getCatColor}
              getCatLabel={getCatLabel}
              {...getRowProps(app)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
