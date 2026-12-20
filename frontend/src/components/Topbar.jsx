import React, { useRef, useEffect } from "react";
import BrandLogo from "./BrandLogo";
import Icon from "./Icon";
import DropdownMenu from "./DropdownMenu";

/**
 * Topbar — brand, search and global actions. Extracted from App.jsx in v3.0.
 *
 * Layout (left → right):
 *   [logo  name]  [ search…  / ]            [+ Add app] [⟳ Check updates •]
 *                                           [Import / Export ▾] | [grid|table]
 *                                           [theme] [settings] [account ▾]
 *
 * Design rules
 *   • Every control is 38px tall with a 16px icon — one rhythm across the bar.
 *   • One primary action (Add app). Everything else is neutral.
 *   • Rare, bulk actions (compose import, backup import/export) share one menu.
 *   • Sign-out lives in the account menu, not next to Settings, so it cannot
 *     be hit by accident.
 *   • Nothing ever leaves the viewport: labels collapse to icons ≤1180px, the
 *     search drops to its own row ≤860px, the theme toggle moves into the
 *     account menu ≤560px, and the row wraps as a last resort.
 *
 * Keyboard: "/" focuses search, Esc clears it.
 */
export default function Topbar({
  appName, appLogo,
  search, setSearch,
  onAdd,
  onCheckAll, checkingAll, schedulerStatus,
  onImportCompose, onImportBackup, onExportBackup,
  viewMode, onViewMode,
  darkMode, onToggleDark,
  onOpenSettings, onOpenSecurity,
  username, onLogout,
  C,
}) {
  const searchRef = useRef(null);

  // "/" focuses the search box unless the user is already typing somewhere
  useEffect(() => {
    const onKey = e => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (document.querySelector(".ov,.sw")) return;      // a dialog is open
      e.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Scheduler health: green = running and last run ok, amber = last run had
  // errors, red = scheduler stopped, muted = unknown.
  const sched = schedulerStatus;
  const schedColor = !sched ? C.muted : !sched.running ? C.danger : sched.last_run_ok === false ? C.warning : C.success;
  const schedText  = !sched ? "Scheduler status unknown"
    : !sched.running ? "Scheduler is not running"
    : `${sched.last_run_ok === false ? "Last run reported errors" : "Scheduler running"} · Last check: ${sched.last_run_at || "never"} · Next: ${sched.next_run_at || "—"}`;

  return (
    <header className="topbar">
      <div className="topbar-in">
        <div className="logo" title={appName}>
          <span className="logo-mark">
            {appLogo
              ? <img src={appLogo} className="logo-img" alt={appName}/>
              : <BrandLogo height={44}/>}
          </span>
          <span className="logo-text">{appName}</span>
        </div>

        <div className="search-wrap" role="search">
          <span className="search-ico"><Icon name="search" size={15}/></span>
          <input ref={searchRef} className="search" type="search" placeholder="Search apps…"
            value={search} onChange={e => setSearch(e.target.value)}
            onKeyDown={e => { if (e.key === "Escape") { setSearch(""); e.currentTarget.blur(); } }}
            aria-label="Search apps by name or image"/>
          <span className="search-end">
            {search
              ? <button type="button" className="search-clear" onClick={() => { setSearch(""); searchRef.current?.focus(); }}
                  aria-label="Clear search" title="Clear search"><Icon name="x" size={14}/></button>
              : <kbd className="search-kbd" aria-hidden="true">/</kbd>}
          </span>
        </div>

        <div className="tr">
          <button type="button" className="tb-btn btn-add-app" onClick={onAdd}
            title="Track a new Docker image" aria-label="Add application">
            <Icon name="plus" size={16} strokeWidth={2.5}/>
            <span className="tb-label">Add app</span>
          </button>

          <button type="button" className="tb-btn tb-collapse btn-check-updates"
            onClick={onCheckAll} disabled={checkingAll}
            aria-label={checkingAll ? "Checking all apps for updates" : "Check all apps for updates"}
            title={schedText}>
            <span className={checkingAll ? "spin" : ""} style={{ display: "inline-flex" }}>
              <Icon name="refresh" size={16}/>
            </span>
            <span className="tb-label tb-label-opt">{checkingAll ? "Checking…" : "Check updates"}</span>
            <span className="sched-dot" style={{ background: schedColor }} aria-hidden="true"/>
          </button>

          <DropdownMenu
            label="Import / Export" icon="database"
            triggerClass="tb-btn tb-collapse"
            title="Import from docker-compose, or back up and restore your app list"
            items={[
              { icon: "upload",   label: "Import docker-compose",  hint: "Bulk-add services from a compose file", onSelect: onImportCompose },
              { icon: "cloudUp",  label: "Restore backup",         hint: "Import apps from a Vigil JSON file",    onSelect: onImportBackup },
              "sep",
              { icon: "download", label: "Export backup",          hint: "Download all tracked apps as JSON",     onSelect: onExportBackup },
            ]}/>

          <span className="tb-sep" aria-hidden="true"/>

          <div className="seg" role="group" aria-label="View mode">
            <button type="button" className={`seg-btn${viewMode === "grid" ? " on" : ""}`}
              onClick={() => onViewMode("grid")} aria-pressed={viewMode === "grid"}
              title="Card grid" aria-label="Card grid view"><Icon name="grid" size={16}/></button>
            <button type="button" className={`seg-btn${viewMode === "compact" ? " on" : ""}`}
              onClick={() => onViewMode("compact")} aria-pressed={viewMode === "compact"}
              title="Compact table" aria-label="Compact table view"><Icon name="list" size={16}/></button>
          </div>

          <button type="button" className="tb-btn tb-icon tb-theme" onClick={onToggleDark}
            title={darkMode ? "Switch to light theme" : "Switch to dark theme"}
            aria-label={darkMode ? "Switch to light theme" : "Switch to dark theme"}>
            <Icon name={darkMode ? "sun" : "moon"} size={16}/>
          </button>

          <button type="button" className="tb-btn tb-icon" onClick={onOpenSettings}
            title="Settings" aria-label="Open settings">
            <Icon name="settings" size={16}/>
          </button>

          <DropdownMenu
            trigger={<span className="avatar">{(username || "?").slice(0, 1)}</span>}
            triggerClass="tb-btn tb-icon" caret={false}
            title={`Account (${username || "unknown"})`} ariaLabel="Account menu"
            header={<>Signed in as <strong>{username || "unknown"}</strong></>}
            items={[
              { icon: "lock",   label: "Account & security", hint: "Password, username, two-factor", onSelect: onOpenSecurity },
              { icon: darkMode ? "sun" : "moon", label: darkMode ? "Light theme" : "Dark theme", onSelect: onToggleDark },
              "sep",
              { icon: "logout", label: "Sign out", onSelect: onLogout, danger: true },
            ]}/>
        </div>
      </div>
    </header>
  );
}
