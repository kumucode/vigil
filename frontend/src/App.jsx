/**
 * App.jsx — composition root.
 *
 * Wires the hooks to the screens and dialogs. Owns only what genuinely spans
 * the whole app: which dialog is open, the form state those dialogs are seeded
 * with, filters/sort, and the bootstrap + polling effects.
 *
 * Where things live (v3.0 split — this file was 1,465 lines in v2.7.9):
 *   hooks/useAuth.js         session, change-password/username, TOTP form state
 *   hooks/useTheme.js        preset / accent / view mode → C tokens + css
 *   hooks/useSettings.js     settings form, load/save, custom CSS injection
 *   hooks/useApps.js         apps list + list-only actions (check, update, snooze…)
 *   hooks/useCategories.js   categories, lookups, auto-categorisation, CRUD
 *   hooks/useHostWizard.js   agent hosts + "Add host" wizard state
 *   hooks/useIconSearch.js   icon library search (Customise dialog)
 *   hooks/useToast.js        toast notifications
 *   components/Topbar.jsx    brand, search, global actions
 *   components/CompactTable.jsx      table view (+ hooks/useColumnLayout.js)
 *   dialogs/UpdateErrorDialog.jsx    failed-update troubleshooting
 *
 * RULE: every hook call stays above the auth-screen early returns below.
 * A hook placed after a conditional return is what caused the v2.x
 * black-screen bug (React error #310).
 */
import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import Icon from "./components/Icon";
import Topbar from "./components/Topbar";
import Toast from "./components/Toast";
import CategoryPopover from "./components/CategoryPopover";
import ApplicationCard from "./components/ApplicationCard";
import CompactTable from "./components/CompactTable";
import StatisticsCards from "./components/StatisticsCards";
import DashboardToolbar from "./components/DashboardToolbar";
import LoginScreen from "./pages/LoginScreen";
import ChangePasswordScreen from "./pages/ChangePasswordScreen";
import { copyText, parseImage, stripBlackBackground } from "./services/utils";
import { fetchBrandingPublic } from "./services/api";
import { useAuth } from "./hooks/useAuth";
import { useSettings } from "./hooks/useSettings";
import { useTheme } from "./hooks/useTheme";
import { useToast } from "./hooks/useToast";
import { useApps } from "./hooks/useApps";
import { useCategories } from "./hooks/useCategories";
import { useHostWizard } from "./hooks/useHostWizard";
import { useIconSearch } from "./hooks/useIconSearch";
import AddAppDialog from "./dialogs/AddAppDialog";
import ImportDialog from "./dialogs/ImportDialog";
import ImportAppsDialog from "./dialogs/ImportAppsDialog";
import UpdateDialog from "./dialogs/UpdateDialog";
import OverrideDialog from "./dialogs/OverrideDialog";
import HistoryDialog from "./dialogs/HistoryDialog";
import QuickEditDialogs from "./dialogs/QuickEditDialogs";
import SettingsDialog, { SETTINGS_TABS_WITH_SAVE } from "./dialogs/SettingsDialog";
import UpdateLogDialog from "./dialogs/UpdateLogDialog";
import UpdateErrorDialog from "./dialogs/UpdateErrorDialog";
import HostWizard from "./dialogs/HostWizard";

const EMPTY_OVERRIDE = {
  image: "", name: "", category: "", custom_icon: "", version_source_url: "", notes: "",
  install_path: "", container_id: "", app_url: "", host_id: "", service_name: "", auto_update: "off",
};

// Compact view lists what needs attention first
const STATUS_PRIORITY = { outdated: 0, pinned: 1, unknown: 2, error: 3, "up-to-date": 4 };

const lsGet = (k, fallback) => { try { return localStorage.getItem(k) ?? fallback; } catch (_) { return fallback; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

export default function App() {
  // ── Hooks (all of them — see RULE above) ────────────────────────────────────
  const auth  = useAuth();
  const theme = useTheme();
  const { notif, toast } = useToast();
  const settingsHook = useSettings(auth.api, toast);

  const [schedulerStatus, setSchedulerStatus] = useState(null);
  const appsHook = useApps(auth.api, toast, setSchedulerStatus);
  const { apps, setApps } = appsHook;
  const cats  = useCategories(auth.api, toast, setApps);
  const hostWizard = useHostWizard(auth.api);
  const iconSearch = useIconSearch();

  // Sort / filters
  const [cardOrder, setCardOrder] = useState(() => {
    try { const v = JSON.parse(lsGet("dt-card-order", "[]")); return Array.isArray(v) ? v : []; } catch { return []; }
  });
  const [sortMode, setSortMode]         = useState(() => lsGet("dt-sort", "custom"));
  const [filterCat, setFilterCat]       = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [search, setSearch]             = useState("");

  // Dialogs — `modal` is the single open main dialog:
  // null | "add" | "import" | "import-json" | "edit" | "override" | "history" | "settings"
  const [modal, setModal]           = useState(null);
  const [activeApp, setActiveApp]   = useState(null);
  const [imageInput, setImageInput] = useState("");
  const [parsed, setParsed]         = useState(null);
  const [newVersion, setNewVersion] = useState("");
  const [overData, setOverData]     = useState(EMPTY_OVERRIDE);
  const [pendingIcon, setPendingIcon]         = useState(null);
  const [showInstallPath, setShowInstallPath] = useState(false);
  const [history, setHistory]       = useState([]);
  const [composeText, setComposeText]   = useState("");
  const [importResult, setImportResult] = useState(null);
  const [quickImageApp, setQuickImageApp] = useState(null);
  const [quickImageVal, setQuickImageVal] = useState("");
  const [quickPathApp, setQuickPathApp]   = useState(null);
  const [quickPathVal, setQuickPathVal]   = useState({ install_path: "", container_id: "" });
  const [logModal, setLogModal]       = useState(null);   // null | app
  const [updateLogs, setUpdateLogs]   = useState([]);
  const [revertModal, setRevertModal] = useState(null);   // null | log entry

  const dragId      = useRef(null);
  const dragOver    = useRef(null);
  const iconFileRef = useRef(null);
  const logoFileRef = useRef(null);
  const themeSaveTimer = useRef(null);

  // ── Theme persistence ───────────────────────────────────────────────────────
  // The theme is applied locally at once; the server copy is written shortly
  // after (debounced — the accent picker fires continuously while dragging).
  const { setSettings } = settingsHook;
  const persistTheme = useCallback(next => {
    if (!next) return;
    setSettings(s => ({ ...s, theme_preset: next.preset, app_accent: next.accent }));
    clearTimeout(themeSaveTimer.current);
    themeSaveTimer.current = setTimeout(() => {
      auth.api("/settings", { method: "POST", body: JSON.stringify({ theme_preset: next.preset, app_accent: next.accent }) })
        .catch(() => {});
    }, 600);
  }, [auth.api, setSettings]);

  const changePreset = useCallback((preset, accent) => persistTheme(theme.changePreset(preset, accent)),
    [theme.changePreset, persistTheme]);
  const toggleDark = useCallback(() => persistTheme(theme.toggleDark()), [theme.toggleDark, persistTheme]);
  const changeAccent = useCallback(accent => {
    theme.setAppAccent(accent);
    persistTheme({ preset: theme.themePreset, accent });
  }, [theme.setAppAccent, theme.themePreset, persistTheme]);

  const applyBranding = useCallback(b => {
    if (!b) return;
    theme.setAppName(b.appName || "Vigil");
    if (b.rawLogo) stripBlackBackground(b.rawLogo).then(theme.setAppLogo);
    else theme.setAppLogo("");
  }, [theme.setAppName, theme.setAppLogo]);

  // ── Bootstrap (public, before auth): categories + branding ─────────────────
  useEffect(() => {
    cats.loadCategoriesPublic();
    (async () => {
      try {
        const b = await fetchBrandingPublic();
        if (!b) return;
        applyBranding({ appName: b.app_name, rawLogo: b.app_logo });
        theme.applyServerTheme(b.theme_preset, b.app_accent);
      } catch (_) {}
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { document.title = theme.appName || "Vigil"; }, [theme.appName]);

  const loadHealth = useCallback(async () => {
    try { const d = await auth.api("/health"); setSchedulerStatus(d.scheduler); } catch (_) {}
  }, [auth.api]);

  // ── After login: load everything, then keep it fresh ───────────────────────
  useEffect(() => {
    if (auth.authState !== "app") return;
    (async () => {
      await cats.loadCategories();          // first, so recategorize has them
      await appsHook.loadApps();
      appsHook.recategorize();
      loadHealth();
      hostWizard.loadHosts();
      const b = await settingsHook.loadSettings();
      if (b) {
        applyBranding(b);
        theme.applyServerTheme(b.themePreset, b.appAccent);
      }
    })();
    // Poll health every 30s and apps every 60s; also refresh on tab focus
    const tHealth = setInterval(loadHealth, 30000);
    const tApps   = setInterval(appsHook.loadApps, 60000);
    const onFocus = () => appsHook.loadApps();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(tHealth);
      clearInterval(tApps);
      window.removeEventListener("focus", onFocus);
    };
  }, [auth.authState]); // eslint-disable-line react-hooks/exhaustive-deps

  // Probe the private CA when the Agents tab opens
  useEffect(() => {
    if (modal === "settings" && settingsHook.settingsTab === "agents") hostWizard.checkCa();
  }, [modal, settingsHook.settingsTab]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Sort + filter ───────────────────────────────────────────────────────────
  const sortedApps = useMemo(() => {
    const list = [...apps];
    if (sortMode === "az")      list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sortMode === "za") list.sort((a, b) => b.name.localeCompare(a.name));
    else if (cardOrder.length) {
      const pos = new Map(cardOrder.map((id, i) => [id, i]));
      list.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : Infinity) - (pos.has(b.id) ? pos.get(b.id) : Infinity));
    }
    return list;
  }, [apps, sortMode, cardOrder]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedApps.filter(a => {
      if (filterCat !== "all" && (a.category || "uncategorized") !== filterCat) return false;
      if (filterStatus !== "all" && a.status !== filterStatus) return false;
      if (q && !a.name.toLowerCase().includes(q) && !(a.image || "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [sortedApps, filterCat, filterStatus, search]);

  const filteredCompact = useMemo(
    () => [...filtered].sort((a, b) => (STATUS_PRIORITY[a.status] ?? 5) - (STATUS_PRIORITY[b.status] ?? 5)),
    [filtered]
  );

  const changeSortMode = m => { setSortMode(m); lsSet("dt-sort", m); };
  const clearFilters   = () => { setFilterCat("all"); setFilterStatus("all"); setSearch(""); };
  const hasFilters     = filterCat !== "all" || filterStatus !== "all" || !!search.trim();

  // ── Drag and drop (grid, custom order) ──────────────────────────────────────
  const handleDrop = () => {
    const from = dragId.current, to = dragOver.current;
    dragId.current = null; dragOver.current = null;
    if (from == null || to == null || from === to) return;
    const ids = sortedApps.map(a => a.id);
    const fromIdx = ids.indexOf(from), toIdx = ids.indexOf(to);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, from);
    setCardOrder(ids);
    lsSet("dt-card-order", JSON.stringify(ids));
    changeSortMode("custom");
  };

  // ── Dialog openers / actions ────────────────────────────────────────────────
  const closeModal = () => setModal(null);

  const openAdd = () => { setImageInput(""); setParsed(null); setModal("add"); };
  const openImportCompose = () => { setImportResult(null); setComposeText(""); setModal("import"); };
  const openSettings = tab => { settingsHook.setSettingsTab(tab); setModal("settings"); };

  const handleInput = v => {
    setImageInput(v);
    try { setParsed(v.trim() ? parseImage(v) : null); } catch { setParsed(null); }
  };

  const addApp = async () => {
    if (!parsed) return;
    try {
      const a = await auth.api("/apps", { method: "POST", body: JSON.stringify({
        image: parsed.image, name: parsed.name, version: parsed.version, category: cats.autoCategory(parsed.image),
      })});
      setApps(p => [a, ...p]);
      closeModal(); setImageInput(""); setParsed(null);
      toast(`Added ${parsed.name}!`);
      // Check straight away so status/latest resolve without waiting for the scheduler
      auth.api(`/apps/${a.id}/check`, { method: "POST" }).then(appsHook.replaceApp).catch(() => {});
    } catch (e) { toast(e.message || "Error", "error"); }
  };

  const importCompose = async () => {
    if (!composeText.trim()) return;
    try {
      const r = await auth.api("/apps/import", { method: "POST", body: JSON.stringify({ compose: composeText }) });
      setImportResult(r);
      await appsHook.loadApps();
      toast(`Imported ${r.added.length} app(s)!`);
    } catch (e) { toast(e.message || "Import failed", "error"); }
  };

  const openEditVersion = app => { setActiveApp(app); setNewVersion(app.version); setModal("edit"); };

  const updateVersion = async () => {
    if (!activeApp || !newVersion) return;
    try {
      appsHook.replaceApp(await auth.api(`/apps/${activeApp.id}`, { method: "PATCH", body: JSON.stringify({ version: newVersion }) }));
      closeModal(); setNewVersion(""); toast("Updated!");
    } catch (e) { toast(e.message || "Failed", "error"); }
  };

  const openOverride = app => {
    setActiveApp(app); setPendingIcon(null); setShowInstallPath(false);
    iconSearch.reset();
    iconSearch.loadLibrary();   // background fetch, once
    setOverData({
      image: app.image || "", name: app.name || "", category: app.category || "uncategorized",
      custom_icon: app.custom_icon || "", version_source_url: app.version_source_url || "", notes: app.notes || "",
      install_path: app.install_path || "", container_id: app.container_id || "", app_url: app.app_url || "",
      host_id: app.host_id || "", service_name: app.service_name || "", auto_update: app.auto_update || "off",
    });
    setModal("override");
  };

  const saveOverride = async () => {
    if (!activeApp) return;
    try {
      const patch = {
        category: overData.category,
        custom_icon: overData.custom_icon,
        version_source_url: overData.version_source_url,
        notes: overData.notes,
        install_path: overData.install_path,
        container_id: overData.container_id,
        app_url: overData.app_url,
        host_id: overData.host_id || null,
        service_name: overData.service_name,
        auto_update: overData.auto_update,
      };
      // Only send image / name when they actually changed
      if (overData.image.trim() && overData.image.trim() !== activeApp.image) patch.image = overData.image.trim();
      if (overData.name.trim() && overData.name.trim() !== activeApp.name) patch.name = overData.name.trim();

      let u = await auth.api(`/apps/${activeApp.id}`, { method: "PATCH", body: JSON.stringify(patch) });
      if (pendingIcon) {
        const withIcon = await auth.api(`/apps/${activeApp.id}/icon`, { method: "POST", body: JSON.stringify({ data_uri: pendingIcon }) });
        if (withIcon) u = withIcon;
      }
      appsHook.replaceApp(u);
      closeModal(); toast("Saved!");
      // Re-check so the card reflects the new settings without waiting for the scheduler
      auth.api(`/apps/${u.id}/check`, { method: "POST" }).then(appsHook.replaceApp).catch(() => {});
    } catch (e) { toast(e.message || "Failed", "error"); }
  };

  const handleIconFile = e => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => setPendingIcon(ev.target.result);
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleLogoFile = e => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => setSettings(s => ({ ...s, app_logo: ev.target.result }));
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const openHistory = async app => {
    setActiveApp(app); setHistory([]); setModal("history");
    try { setHistory(await auth.api(`/apps/${app.id}/history`)); } catch { setHistory([]); }
  };

  const saveSettings = async () => {
    // Always store the live theme with the rest, so the server copy can
    // never drift from what the user is looking at.
    const b = await settingsHook.saveSettings({ theme_preset: theme.themePreset, app_accent: theme.appAccent });
    if (!b) return;                       // save failed — keep the dialog open
    theme.setAppName(b.appName);
    theme.setAppLogo(b.strippedLogo);
    closeModal();
  };

  // ── Keyboard: Esc closes the open dialog, Enter confirms it ────────────────
  // The handler is re-pointed every render so it never acts on stale form
  // state (the v2.x version captured `overData` from an old render).
  const keyHandler = useRef(null);
  keyHandler.current = e => {
    if (!modal) return;
    const t = e.target;
    if (e.key === "Escape") { e.preventDefault(); closeModal(); return; }
    if (e.key !== "Enter" || e.isComposing) return;
    // Enter keeps its native meaning on these: newline, activate, open, submit
    if (t.tagName === "TEXTAREA" || t.tagName === "BUTTON" || t.tagName === "A" || t.tagName === "SELECT") return;
    if (t.closest?.("form, .cat-selector, [role=menu]")) return;
    if (modal === "add" && parsed)                 { e.preventDefault(); addApp(); }
    else if (modal === "import" && composeText.trim()) { e.preventDefault(); importCompose(); }
    else if (modal === "edit" && newVersion && newVersion !== activeApp?.version) { e.preventDefault(); updateVersion(); }
    else if (modal === "override" && activeApp)    { e.preventDefault(); saveOverride(); }
    else if (modal === "settings" && SETTINGS_TABS_WITH_SAVE.has(settingsHook.settingsTab)) { e.preventDefault(); saveSettings(); }
  };
  useEffect(() => {
    const handler = e => keyHandler.current?.(e);
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  // ── Theme ─────────────────────────────────────────────────────────────────
  const C = theme.C;
  const css = theme.css;

  // ── Auth screens (no hooks below this line) ────────────────────────────────
  if (auth.authState === "loading") return (
    <><style>{css}</style>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: C.bg, color: C.accentText }}>
      <span className="spin" role="status" aria-label="Loading"><Icon name="refresh" size={30}/></span>
    </div></>
  );
  if (auth.authState === "login") return (
    <><style>{css}</style>
    <LoginScreen onLogin={auth.handleLogin} appName={theme.appName} appLogo={theme.appLogo} C={C}/></>
  );
  if (auth.authState === "change_pw") return (
    <><style>{css}</style>
    <ChangePasswordScreen onDone={auth.handlePwChanged} appName={theme.appName} appLogo={theme.appLogo} C={C}/></>
  );

  // Props shared by the grid card and the compact row for one app
  const cardProps = app => ({
    updating: appsHook.isUpdating(app.id),
    actions: {
      update:      () => appsHook.triggerUpdate(app),
      openIcon:    () => openOverride(app),
      editImage:   () => { setQuickImageApp(app); setQuickImageVal((app.image || "") + (app.version ? ":" + app.version : "")); },
      editVersion: () => openEditVersion(app),
      copyLatest:  () => { if (app.latest_version) { copyText(app.latest_version); toast(`Copied ${app.latest_version}`); } },
      checkNow:    () => appsHook.checkNow(app),
    },
    menuProps: {
      app, categories: cats.categories, C, api: auth.api, toast,
      setApps, setModal,
      setSettingsTab: settingsHook.setSettingsTab,
      setUpdateLogs, setLogModal,
      setQuickPathApp, setQuickPathVal,
      openOverride, openHistory,
      snoozeApp: appsHook.snoozeApp, clearSnooze: appsHook.clearSnooze,
      ignoreVersion: appsHook.ignoreVersion, removeApp: appsHook.removeApp,
      checkNow: appsHook.checkNow,
    },
  });

  const visible = theme.viewMode === "compact" ? filteredCompact : filtered;

  return (
    <><style>{css}</style>
    <input ref={iconFileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={handleIconFile}/>
    <input ref={logoFileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={handleLogoFile}/>

    <Topbar
      C={C}
      appName={theme.appName} appLogo={theme.appLogo}
      search={search} setSearch={setSearch}
      onAdd={openAdd}
      onCheckAll={appsHook.checkAll} checkingAll={appsHook.checkingAll} schedulerStatus={schedulerStatus}
      onImportCompose={openImportCompose}
      onImportBackup={() => setModal("import-json")}
      onExportBackup={appsHook.exportApps}
      viewMode={theme.viewMode} onViewMode={theme.changeViewMode}
      darkMode={theme.darkMode} onToggleDark={toggleDark}
      onOpenSettings={() => openSettings("notifications")}
      onOpenSecurity={() => openSettings("security")}
      username={auth.currentUser?.username} onLogout={auth.handleLogout}
    />

    <main className="main">
      {auth.currentUser?.must_change_pw && (
        <div className="warn-banner" role="alert">
          <Icon name="alertTriangle" size={16}/>
          <span>You're using the default password. Change it in{" "}
            <span className="link" onClick={() => openSettings("security")}>Settings → Security</span>.</span>
        </div>
      )}

      <StatisticsCards apps={apps} C={C} filterStatus={filterStatus} onFilter={setFilterStatus}/>

      <DashboardToolbar
        apps={apps}
        C={C}
        categories={cats.categories}
        filterStatus={filterStatus} setFilterStatus={setFilterStatus}
        filterCat={filterCat}       setFilterCat={setFilterCat}
        sortMode={sortMode}         setSortMode={changeSortMode}
        viewMode={theme.viewMode}
        getCatColor={cats.getCatColor} getCatLabel={cats.getCatLabel}
        setCatPopover={cats.setCatPopover}
        shownCount={visible.length}
      />

      {/* Category editor (new / edit) */}
      {cats.catPopover && (
        <CategoryPopover
          cat={cats.catPopover === "new" ? null : cats.catPopover}
          C={C}
          onSave={(payload, id) => cats.saveCat(payload, cats.catPopover === "new" ? null : id)}
          onDelete={cats.deleteCat}
          onClose={() => cats.setCatPopover(null)}/>
      )}

      {appsHook.loading && apps.length === 0 && (
        <div className="empty"><span className="spin" role="status" aria-label="Loading apps"><Icon name="refresh" size={26}/></span></div>
      )}

      {!appsHook.loading && visible.length === 0 && (apps.length === 0 ? (
        <div className="empty">
          <div className="ei"><Icon name="box" size={44} style={{ opacity: .45 }}/></div>
          <div className="et">No applications yet</div>
          <p style={{ marginBottom: 20 }}>Add a Docker image or import a docker-compose.yml to start tracking.</p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button className="btn btn-g" onClick={openImportCompose}><Icon name="upload" size={15}/> Import docker-compose</button>
            <button className="btn btn-g" onClick={() => setModal("import-json")}><Icon name="cloudUp" size={15}/> Restore backup</button>
            <button className="btn btn-p" onClick={openAdd}><Icon name="plus" size={15}/> Add app</button>
          </div>
        </div>
      ) : (
        <div className="empty">
          <div className="ei"><Icon name="search" size={40} style={{ opacity: .45 }}/></div>
          <div className="et">No apps match your filters</div>
          <p style={{ marginBottom: 20 }}>{apps.length} app{apps.length === 1 ? "" : "s"} tracked — none match the current search or filters.</p>
          {hasFilters && <button className="btn btn-g" onClick={clearFilters}><Icon name="x" size={15}/> Clear filters</button>}
        </div>
      ))}

      {visible.length > 0 && theme.viewMode === "grid" && (
        <div className="grid">
          {filtered.map(app => (
            <ApplicationCard
              key={app.id}
              app={app}
              C={C}
              getCatColor={cats.getCatColor}
              getCatLabel={cats.getCatLabel}
              {...cardProps(app)}
              dragHandlers={{
                onDragStart: e => { dragId.current = app.id; e.dataTransfer.effectAllowed = "move"; },
                onDragOver:  e => { e.preventDefault(); e.currentTarget.classList.add("drag-over-card"); dragOver.current = app.id; },
                onDragLeave: e => e.currentTarget.classList.remove("drag-over-card"),
                onDrop:      e => { e.preventDefault(); e.currentTarget.classList.remove("drag-over-card"); handleDrop(); },
                onDragEnd:   () => document.querySelectorAll(".drag-over-card").forEach(el => el.classList.remove("drag-over-card")),
              }}
            />
          ))}
        </div>
      )}

      {visible.length > 0 && theme.viewMode === "compact" && (
        <CompactTable
          apps={filteredCompact}
          C={C}
          getCatColor={cats.getCatColor}
          getCatLabel={cats.getCatLabel}
          getRowProps={cardProps}
        />
      )}
    </main>

    {/* ══ Dialogs ═══════════════════════════════════════════════════════════ */}
    <AddAppDialog
      open={modal === "add"} onClose={() => { closeModal(); setImageInput(""); setParsed(null); }} C={C}
      imageInput={imageInput} handleInput={handleInput} parsed={parsed} addApp={addApp}
      getCatLabel={cats.getCatLabel} getCatColor={cats.getCatColor} autoCategory={cats.autoCategory}
    />

    <ImportDialog
      open={modal === "import"} onClose={closeModal} C={C}
      composeText={composeText} setComposeText={setComposeText} importResult={importResult} importCompose={importCompose}
    />

    <ImportAppsDialog
      open={modal === "import-json"} onClose={closeModal} C={C}
      api={auth.api} setApps={setApps} toast={toast}
    />

    <UpdateDialog
      open={modal === "edit"} onClose={closeModal}
      activeApp={activeApp} newVersion={newVersion} setNewVersion={setNewVersion} updateVersion={updateVersion}
    />

    <OverrideDialog
      open={modal === "override"} onClose={closeModal} C={C} api={auth.api}
      activeApp={activeApp} overData={overData} setOverData={setOverData}
      pendingIcon={pendingIcon} setPendingIcon={setPendingIcon} iconSearch={iconSearch}
      iconFileRef={iconFileRef} clearAppIcon={appsHook.clearAppIcon}
      showInstallPath={showInstallPath} setShowInstallPath={setShowInstallPath}
      categories={cats.categories} hosts={hostWizard.hosts} getCatColor={cats.getCatColor}
      saveOverride={saveOverride}
      onManageHosts={() => openSettings("agents")}
    />

    <QuickEditDialogs
      api={auth.api} setApps={setApps} toast={toast} C={C}
      quickImageApp={quickImageApp} setQuickImageApp={setQuickImageApp}
      quickImageVal={quickImageVal} setQuickImageVal={setQuickImageVal}
      quickPathApp={quickPathApp} setQuickPathApp={setQuickPathApp}
      quickPathVal={quickPathVal} setQuickPathVal={setQuickPathVal}
    />

    <HistoryDialog open={modal === "history"} onClose={closeModal} activeApp={activeApp} history={history} C={C}/>

    <SettingsDialog
      open={modal === "settings"} onClose={closeModal} C={C} api={auth.api} toast={toast}
      settingsTab={settingsHook.settingsTab} setSettingsTab={settingsHook.setSettingsTab}
      settings={settingsHook.settings} setSettings={settingsHook.setSettings} saveSettings={saveSettings}
      schedulerStatus={schedulerStatus}

      showChatId={settingsHook.showChatId} setShowChatId={settingsHook.setShowChatId}
      tgTesting={settingsHook.tgTesting} setTgTesting={settingsHook.setTgTesting}
      tgTestMsg={settingsHook.tgTestMsg} setTgTestMsg={settingsHook.setTgTestMsg}
      telegramSet={settingsHook.telegramSet} clearTelegram={settingsHook.clearTelegram}

      logoFileRef={logoFileRef} themePreset={theme.themePreset} appAccent={theme.appAccent}
      setAppAccent={changeAccent} changePreset={changePreset} toggleDark={toggleDark}

      currentUser={auth.currentUser} setCurrentUser={auth.setCurrentUser}
      cuForm={auth.cuForm} setCuForm={auth.setCuForm} cuError={auth.cuError} submitChangeUsername={auth.submitChangeUsername}
      cpForm={auth.cpForm} setCpForm={auth.setCpForm} cpError={auth.cpError} submitChangePw={auth.submitChangePw}

      regenPw={auth.regenPw} setRegenPw={auth.setRegenPw}
      totpError={auth.totpError} setTotpError={auth.setTotpError}
      totpDisablePw={auth.totpDisablePw} setTotpDisablePw={auth.setTotpDisablePw}
      totpLoading={auth.totpLoading} setTotpLoading={auth.setTotpLoading}
      totpSetup={auth.totpSetup} setTotpSetup={auth.setTotpSetup}
      totpConfirmCode={auth.totpConfirmCode} setTotpConfirmCode={auth.setTotpConfirmCode}
      backupCodes={auth.backupCodes} setBackupCodes={auth.setBackupCodes}

      {...hostWizard}
    />

    <UpdateLogDialog
      C={C} api={auth.api} toast={toast} setApps={setApps}
      logModal={logModal} setLogModal={setLogModal}
      updateLogs={updateLogs} setUpdateLogs={setUpdateLogs}
      revertModal={revertModal} setRevertModal={setRevertModal}
    />

    <HostWizard
      {...hostWizard}
      onClose={() => hostWizard.setHostModal(null)}
      api={auth.api} toast={toast} C={C}
    />

    <UpdateErrorDialog
      updateError={appsHook.updateError} C={C} toast={toast}
      onClose={() => appsHook.setUpdateError(null)}
      onRetry={app => { appsHook.setUpdateError(null); appsHook.triggerUpdate(app); }}
      retrying={!!appsHook.updateError && appsHook.isUpdating(appsHook.updateError.app?.id)}
    />

    <Toast notif={notif} C={C}/>
    </>
  );
}
