/**
 * ApplicationCard.jsx
 *
 * Owns all visual rendering for one application entry. Renders as a grid
 * card (default) or as a compact table row (`compact`). Both modes share the
 * same props and action callbacks.
 *
 * State ownership:
 *   Business logic → App.jsx / hooks/useApps.js (updating, apps list, dialogs)
 *   Visual-only    → this component and CSS (theme/globalCss.js)
 *
 * Text rules (v3.0): the app name wraps to two lines before it truncates;
 * the image string and compact-table cells truncate with an ellipsis and
 * always carry a `title` with the full value. Nothing clips silently.
 */
import React from "react";
import { STATUS_LABEL } from "../services/designTokens";
import AppIcon from "./AppIcon";
import ChannelPill, { resolveChannelUrl } from "./ChannelPill";
import CardMenu from "./CardMenu";
import Icon from "./Icon";

// Slow, calm spinner used while an update is in flight (1.4s per rotation)
const UpdateSpinner = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
    style={{ animation: "sp 1.4s linear infinite", display: "inline-block" }} aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
  </svg>
);

/** Colour of the "latest version" value for a given status. */
function latestColor(status, C) {
  const S = C.statusMap;
  if (status === "outdated")   return S.outdated.fg;
  if (status === "up-to-date") return S["up-to-date"].fg;
  if (status === "error")      return S.error.fg;
  if (status === "unknown")    return S.unknown.fg;
  if (status === "pinned")     return C.muted;
  return C.text;
}

export default function ApplicationCard({
  app,
  C,
  updating   = false,   // is this app currently running an update?
  compact    = false,   // false = grid card | true = compact table row
  gtc        = "",      // CSS grid-template-columns (compact mode only)
  getCatColor,
  getCatLabel,
  actions    = {},      // { update, openIcon, editImage, editVersion, copyLatest, checkNow }
  menuProps  = {},      // forwarded to <CardMenu>
  dragHandlers = {},    // { onDragStart, onDragOver, onDragLeave, onDrop, onDragEnd }
}) {
  const catColor  = getCatColor(app.category);
  const catLabel  = getCatLabel(app.category);
  const st        = C.statusMap[app.status] || { fg: C.muted, bg: C.card, border: C.border };
  const isSnoozed = app.snoozed_until && new Date(app.snoozed_until) > new Date();
  const isIgnored = app.ignored_version && app.ignored_version === app.latest_version;
  const isOut     = app.status === "outdated";
  const canDeploy = !!app.host_id && isOut;
  const imageFull = `${app.image || ""}${app.version ? ":" + app.version : ""}`;

  // Status pill — switches to accent "Updating…" while an update is in flight
  const pill = updating
    ? { bg: C.accent + "1e", fg: C.accentText, border: C.accent + "55", label: "Updating…" }
    : { bg: st.bg, fg: st.fg, border: st.border, label: STATUS_LABEL[app.status] || app.status };

  const statusPill = (
    <span className="sb" style={{ background: pill.bg, color: pill.fg, border: `1px solid ${pill.border}` }}>
      <span className="sb-dot" style={{ animation: updating ? "pulse 1.4s ease-in-out infinite" : "none" }}/>
      {pill.label}
    </span>
  );

  // ── Compact table row ──────────────────────────────────────────────────────
  if (compact) {
    return (
      <div role="row" tabIndex={0}
        aria-label={`${app.name}, ${STATUS_LABEL[app.status] || app.status}`}
        className={`ct-tr${isOut ? " outdated" : ""}`}
        style={{ gridTemplateColumns: gtc }}>

        <div className="ct-cell ct-cell-drag" aria-hidden="true"><Icon name="drag" size={14}/></div>

        <div className="ct-cell ct-cell-app" role="cell">
          <AppIcon name={app.name} image={app.image || ""} customIcon={app.custom_icon}
            iconData={app.icon_data} appId={app.id} hasIcon={app.has_icon} catColor={catColor}
            size={32} clickable onClick={actions.openIcon}/>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="ct-name" title={app.name}>{app.name}</div>
            <div className="ct-img" title={app.image}>{app.image}</div>
          </div>
        </div>

        <div className="ct-cell ct-cell-center" role="cell">
          <span className="ct-cat" title={catLabel}>{catLabel}</span>
        </div>

        <div className="ct-cell ct-ver click" role="cell"
          onClick={actions.editVersion}
          title={`${app.version || "—"} — click to edit version`}>
          {app.version || "—"}
        </div>

        <div className={`ct-cell ct-ver${app.latest_version ? " click" : ""}`} role="cell"
          style={{ color: latestColor(app.status, C), fontWeight: isOut ? 700 : 400 }}
          title={app.latest_version ? `${app.latest_version} — click to copy` : "No version data"}
          onClick={actions.copyLatest}>
          {app.latest_version || "—"}
        </div>

        <div className="ct-cell ct-cell-center" role="cell">{statusPill}</div>

        <div className="ct-cell ct-actions" role="cell">
          <button type="button" className={`ic-action${canDeploy ? " deploy" : ""}`}
            title={updating ? "Update in progress…" : canDeploy ? `Deploy update for ${app.name}` : "No update to deploy"}
            aria-label={`Deploy update for ${app.name}`}
            disabled={!canDeploy || updating}
            onClick={actions.update}>
            {updating ? <UpdateSpinner/> : <Icon name="cloudUp" size={16}/>}
          </button>
          <button type="button" className="ic-action" title={`Check ${app.name} now`}
            aria-label={`Check ${app.name} now`} onClick={actions.checkNow}>
            <Icon name="refresh" size={16}/>
          </button>
          <CardMenu {...menuProps}/>
        </div>
      </div>
    );
  }

  // ── Grid card ──────────────────────────────────────────────────────────────
  return (
    <div
      className={`card ${app.status}`}
      draggable
      onDragStart={dragHandlers.onDragStart}
      onDragOver={dragHandlers.onDragOver}
      onDragLeave={dragHandlers.onDragLeave}
      onDrop={dragHandlers.onDrop}
      onDragEnd={dragHandlers.onDragEnd}
      style={updating ? {
        transform: "translateY(-3px)",
        boxShadow: `0 12px 36px ${C.accent}28`,
        borderColor: C.accent + "66",
      } : undefined}>

      {/* ── Header: drag / icon / name + status / image ── */}
      <div className="ch">
        <div className="drag-handle" title="Drag to reorder" aria-hidden="true">
          <Icon name="drag" size={16}/>
        </div>

        <AppIcon name={app.name} image={app.image || ""} customIcon={app.custom_icon}
          iconData={app.icon_data} appId={app.id} hasIcon={app.has_icon} catColor={catColor}
          clickable onClick={actions.openIcon}/>

        <div className="ct">
          <div className="ct-top">
            <div className="cn" title={app.name}>{app.name}</div>
            {statusPill}
          </div>
          <div className="ci" onClick={actions.editImage} title={`${imageFull} — click to edit`}>{imageFull}</div>
        </div>
      </div>

      {app.status === "error" && app.last_error && (
        <div className="err-msg" title={`${app.last_error}\n\n(click to expand)`}
          onClick={e => e.currentTarget.classList.toggle("open")}>
          <span className="err-msg-text">{app.last_error}</span>
        </div>
      )}

      {/* ── Version boxes ── */}
      <div className="cv">
        <div className="vb click" onClick={actions.editVersion} title="Click to edit the current version">
          <div className="vl">Current</div>
          <div className="vv">{app.version || "—"}</div>
        </div>

        <div className={`vb${app.latest_version ? " click" : ""}`}
          style={isOut ? { borderColor: C.statusMap.outdated.border } : undefined}
          title={app.status === "pinned"
            ? "Tracking a floating tag — latest release shown for reference"
            : app.latest_version ? "Click to copy version" : undefined}
          onClick={actions.copyLatest}>
          <div className="vl">Latest</div>
          <div className="vv" style={{ color: latestColor(app.status, C) }}>{app.latest_version || "—"}</div>
        </div>
      </div>

      {/* ── Footer: tags + helper text + actions ── */}
      <div className="cf">
        <div className="cf-tags">
          <span className="tag">{catLabel}</span>
          {app.detection_channel && (
            <ChannelPill channel={app.detection_channel}
              url={resolveChannelUrl(app.detection_channel, app.image, app.version_source_url)}/>
          )}
          {isSnoozed && <span className="snooze-badge" title={`Snoozed until ${app.snoozed_until}`}>Snoozed</span>}
          {isIgnored && <span className="ignore-badge" title={`Version ${app.ignored_version} ignored`}>Ignored</span>}
        </div>

        {updating && (
          <div style={{ fontSize: 12.5, color: C.accentText, lineHeight: 1.55, paddingTop: 8,
            borderTop: `1px solid ${C.border}`, animation: "fadeIn .3s ease" }}>
            Update started on remote host.<br/>Usually completes in under 2 minutes.
          </div>
        )}

        <div className="cf-foot">
          {canDeploy && (
            <button type="button" className="ic-action deploy" onClick={actions.update} disabled={updating}
              title={updating ? "Update in progress…" : `Update ${app.name} to ${app.latest_version}`}
              aria-label={`Update ${app.name} to latest version`}>
              {updating ? <UpdateSpinner/> : <Icon name="cloudUp" size={16}/>}
            </button>
          )}
          <CardMenu {...menuProps}/>
        </div>
      </div>
    </div>
  );
}
