import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";

/**
 * CardMenu — per-app quick actions + the "⋯" overflow menu.
 * Shared by the grid card and the compact table row.
 *
 * Quick actions (icon buttons, left → right):
 *   open app URL · agent · remove · install path · snooze/ignore · update log · ⋯
 *
 * Menus render through a portal with position:fixed so they are never
 * clipped by a card or table frame, and are measured after mount so they
 * flip upward / stay inside the viewport near the screen edges.
 */

// Bell with a "snoozed" marker — not part of the shared Icon set
const BellSnoozedIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>
    <line x1="9" y1="4" x2="15" y2="4"/><polyline points="9 1 9 4 15 4 15 1"/>
  </svg>
);

// Robot head — "agent" indicator, not part of the shared Icon set
const AgentIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="8" width="18" height="12" rx="2"/>
    <circle cx="8.5" cy="13.5" r="1.5"/><circle cx="15.5" cy="13.5" r="1.5"/>
    <path d="M9 17h6"/><path d="M12 8V4"/><circle cx="12" cy="3" r="1"/>
  </svg>
);

const FolderIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
  </svg>
);

const LogIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
    <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
  </svg>
);

/**
 * Popover anchored under (or above) a button, kept inside the viewport.
 * Closes on outside mousedown, Escape, scroll or resize.
 */
function Popover({ anchorRef, onClose, children, minWidth }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);   // null until measured (rendered hidden)

  useLayoutEffect(() => {
    const a = anchorRef.current, m = ref.current;
    if (!a || !m) return;
    const r = a.getBoundingClientRect();
    const w = m.offsetWidth, h = m.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let left = Math.min(Math.max(8, r.right - w), vw - w - 8);
    let top  = r.bottom + 4;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 4);   // flip above
    // Sub-menus open to the right unless there is no room
    setPos({ top, left, subLeft: left + w + 200 > vw });
  }, [anchorRef]);

  useEffect(() => {
    const onDown = e => {
      if (anchorRef.current?.contains(e.target) || ref.current?.contains(e.target)) return;
      onClose();
    };
    const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    const onScroll = e => { if (!ref.current?.contains(e.target)) onClose(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [anchorRef, onClose]);

  return createPortal(
    <div ref={ref} className={`dd-menu${pos?.subLeft ? " sub-left" : ""}`} role="menu"
      style={{ position: "fixed", top: pos?.top ?? 0, left: pos?.left ?? 0, right: "auto",
        minWidth, visibility: pos ? "visible" : "hidden" }}>
      {children}
    </div>,
    document.body
  );
}

export default function CardMenu({
  app, categories, C, api,
  setApps, setModal, setSettingsTab,
  setUpdateLogs, setLogModal, setQuickPathApp, setQuickPathVal,
  openOverride, openHistory, snoozeApp, clearSnooze, ignoreVersion, removeApp, checkNow,
  toast,
}) {
  const [open, setOpen]         = useState(false);
  const [catOpen, setCatOpen]   = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const btnRef  = useRef(null);
  const bellRef = useRef(null);

  const closeMenu = () => { setOpen(false); setCatOpen(false); };

  const isSnoozed  = app.snoozed_until && new Date(app.snoozed_until) > new Date();
  const isIgnored  = app.ignored_version && app.ignored_version === app.latest_version;
  const currentCat = categories.find(c => c.key === app.category);
  const hasPath    = !!(app.install_path || app.container_id);

  const patch = body =>
    api(`/apps/${app.id}`, { method: "PATCH", body: JSON.stringify(body) })
      .then(u => setApps(p => p.map(a => (a.id === app.id ? u : a))))
      .catch(e => toast?.(e.message || "Failed", "error"));

  const viewLogs = async () => {
    try {
      const logs = await api(`/apps/${app.id}/logs`);
      setUpdateLogs(logs); setLogModal(app);
    } catch (e) { toast?.(e.message || "Could not load the update log", "error"); }
  };

  const confirmRemove = () => {
    if (window.confirm(`Remove ${app.name} from Vigil?\n\nThis only stops tracking it — the container itself is not touched.`)) removeApp(app.id);
  };

  return (
    <div className="dd-wrap">
      <button type="button" className={`ic-action${app.app_url ? "" : " idle"}`}
        title={app.app_url ? `Open app — ${app.app_url}` : "Add a domain (opens Customise)"}
        aria-label={app.app_url ? `Open ${app.name}` : `Add a domain for ${app.name}`}
        onClick={() => { if (app.app_url) window.open(app.app_url, "_blank", "noopener"); else openOverride(app); }}>
        <Icon name="external" size={16}/>
      </button>

      <button type="button" className={`ic-action${app.host_id ? "" : " idle"}`}
        title={app.host_id ? "Agent connected — manage in Settings → Agents" : "Set up a remote agent"}
        aria-label="Agent settings"
        onClick={() => { setModal("settings"); setSettingsTab("agents"); }}>
        <AgentIcon/>
      </button>

      <button type="button" className="ic-action idle del" onClick={confirmRemove}
        title="Remove this app" aria-label={`Remove ${app.name}`}>
        <Icon name="trash" size={16}/>
      </button>

      <button type="button" className={`ic-action${hasPath ? "" : " idle"}`}
        title={hasPath ? `Path: ${app.install_path || "—"}  |  Container: ${app.container_id || "—"}` : "Set install path / container ID"}
        aria-label="Install path and container ID"
        onClick={() => { setQuickPathApp(app); setQuickPathVal({ install_path: app.install_path || "", container_id: app.container_id || "" }); }}>
        <FolderIcon/>
      </button>

      <button type="button" ref={bellRef}
        className={`ic-action${isSnoozed ? " warn" : isIgnored ? "" : " idle"}`}
        onClick={() => setBellOpen(o => !o)}
        aria-haspopup="menu" aria-expanded={bellOpen} aria-label="Snooze or ignore updates"
        title={isIgnored ? "Ignored — click to manage" : isSnoozed ? "Snoozed — click to manage" : "Snooze or ignore this update"}>
        {isIgnored ? <Icon name="bellOff" size={16}/> : isSnoozed ? <BellSnoozedIcon/> : <Icon name="bell" size={16}/>}
      </button>

      {app.host_id && (
        <button type="button" className="ic-action" title="Update log" aria-label="Update log" onClick={viewLogs}>
          <LogIcon/>
        </button>
      )}

      <button type="button" ref={btnRef} className="ic-action more" onClick={() => (open ? closeMenu() : setOpen(true))}
        aria-haspopup="menu" aria-expanded={open} title="More options" aria-label={`More options for ${app.name}`}>
        <Icon name="moreH" size={16}/>
      </button>

      {bellOpen && (
        <Popover anchorRef={bellRef} onClose={() => setBellOpen(false)} minWidth={180}>
          <div className="dd-lbl">Snooze</div>
          {isSnoozed
            ? <div className="dd-item" role="menuitem" onClick={() => { clearSnooze(app); setBellOpen(false); }}>
                <Icon name="bell" size={15}/> Clear snooze
              </div>
            : [[1, "1 day"], [7, "1 week"], [30, "1 month"]].map(([days, label]) => (
                <div key={days} className="dd-item" role="menuitem" onClick={() => { snoozeApp(app, days); setBellOpen(false); }}>
                  <BellSnoozedIcon size={15}/> {label}
                </div>
              ))}
          <div className="dd-sep"/>
          {isIgnored
            ? <div className="dd-item" role="menuitem" onClick={() => { patch({ ignored_version: "" }); setBellOpen(false); }}>
                <Icon name="bell" size={15}/> Un-ignore
              </div>
            : <div className="dd-item" role="menuitem" onClick={() => { ignoreVersion(app); setBellOpen(false); }}>
                <Icon name="bellOff" size={15}/> Ignore this version
              </div>}
        </Popover>
      )}

      {open && (
        <Popover anchorRef={btnRef} onClose={closeMenu}>
          <div className="dd-item" role="menuitem" onClick={() => { closeMenu(); openOverride(app); }}>
            <Icon name="edit" size={15}/> Customise
          </div>
          {checkNow && (
            <div className="dd-item" role="menuitem" onClick={() => { closeMenu(); checkNow(app); }}>
              <Icon name="refresh" size={15}/> Check now
            </div>
          )}
          <div className="dd-item" role="menuitem" onClick={() => { closeMenu(); openHistory(app); }}>
            <Icon name="history" size={15}/> Version history
          </div>
          {app.version_source_url && (
            <div className="dd-item" role="menuitem"
              onClick={() => { window.open(app.version_source_url, "_blank", "noopener"); closeMenu(); }}>
              <Icon name="external" size={15}/> Release notes
            </div>
          )}
          <div className="dd-sep"/>
          <div className="dd-item" role="menuitem" aria-haspopup="menu" aria-expanded={catOpen}
            style={{ justifyContent: "space-between", position: "relative", background: catOpen ? C.hover : undefined }}
            onClick={e => { e.stopPropagation(); setCatOpen(o => !o); }}>
            <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: currentCat?.color || C.muted, flexShrink: 0 }}/>
              <span className="trunc" style={{ maxWidth: 150 }}>{currentCat?.label || "Category"}</span>
            </span>
            <Icon name="chevronRight" size={14}/>
            {catOpen && (
              <div className="dd-sub" onClick={e => e.stopPropagation()}>
                {categories.map(c => (
                  <div key={c.key} className={`dd-item${app.category === c.key ? " sel" : ""}`} role="menuitem"
                    onClick={() => { patch({ category: c.key }); closeMenu(); }}>
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.color, flexShrink: 0 }}/>
                    <span style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{c.label}</span>
                    {app.category === c.key && <Icon name="check" size={14} style={{ marginLeft: "auto" }}/>}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="dd-sep"/>
          <div className="dd-lbl">Notify me about</div>
          {[["always", "Every update"], ["major_only", "Major versions only"], ["never", "Never"]].map(([p, label]) => (
            <div key={p} className={`dd-item${app.notify_policy === p ? " sel" : ""}`} role="menuitem"
              onClick={() => { patch({ notify_policy: p }); closeMenu(); }}>
              <span style={{ width: 15, display: "inline-flex" }}>{app.notify_policy === p && <Icon name="check" size={14}/>}</span>
              {label}
            </div>
          ))}
        </Popover>
      )}
    </div>
  );
}
