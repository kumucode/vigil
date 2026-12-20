import { useState, useCallback, useRef } from "react";

/**
 * useApps — tracked-apps list and every action that only touches that list.
 *
 * Extracted from App.jsx in v3.0. Actions that also drive a dialog (add,
 * customise, edit version, …) stay in App.jsx next to the dialog state.
 *
 *   api    authenticated fetch wrapper from useAuth
 *   toast  from useToast
 *   onSchedulerStatus(status)  called with the scheduler block of /health
 */
export function useApps(api, toast, onSchedulerStatus) {
  const [apps, setApps]               = useState([]);
  const [loading, setLoading]         = useState(true);
  const [checkingAll, setCheckingAll] = useState(false);
  // { [appId]: true } — apps with an update request in flight (concurrent-safe)
  const [updatingApps, setUpdatingApps] = useState({});
  const updatingRef = useRef({});
  // { app, message } — drives dialogs/UpdateErrorDialog.jsx
  const [updateError, setUpdateError] = useState(null);

  const replaceApp = useCallback(u => {
    if (u && u.id != null) setApps(p => p.map(a => (a.id === u.id ? u : a)));
  }, []);

  const loadApps = useCallback(async () => {
    try {
      const list = await api("/apps");
      setApps(list);
      return list;
    } catch (_) { return []; }
    finally { setLoading(false); }
  }, [api]);

  // Ask the backend to categorise anything still "uncategorized"
  const recategorize = useCallback(async () => {
    try {
      const result = await api("/apps/recategorize", { method: "POST" });
      if (result && result.updated > 0) {
        setApps(result.apps);
        toast(`Auto-categorized ${result.updated} app(s)`);
      }
    } catch (e) {
      console.warn("[Vigil] recategorize failed:", e.message);
    }
  }, [api, toast]);

  const isUpdating = id => !!updatingApps[id];

  const checkNow = useCallback(async app => {
    try { replaceApp(await api(`/apps/${app.id}/check`, { method: "POST" })); }
    catch { toast("Check failed", "error"); }
  }, [api, toast, replaceApp]);

  const removeApp = useCallback(async id => {
    try { await api(`/apps/${id}`, { method: "DELETE" }); setApps(p => p.filter(a => a.id !== id)); toast("Removed", "info"); }
    catch { toast("Failed", "error"); }
  }, [api, toast]);

  const clearAppIcon = useCallback(async app => {
    try {
      replaceApp(await api(`/apps/${app.id}/icon`, { method: "POST", body: JSON.stringify({ data_uri: "" }) }));
      toast("Icon cleared");
    } catch { toast("Failed", "error"); }
  }, [api, toast, replaceApp]);

  const snoozeApp = useCallback(async (app, days) => {
    try {
      replaceApp(await api(`/apps/${app.id}/snooze`, { method: "POST", body: JSON.stringify({ days }) }));
      toast(`Snoozed ${days}d`);
    } catch { toast("Failed", "error"); }
  }, [api, toast, replaceApp]);

  const clearSnooze = useCallback(async app => {
    try { replaceApp(await api(`/apps/${app.id}/snooze`, { method: "DELETE" })); }
    catch { toast("Failed", "error"); }
  }, [api, toast, replaceApp]);

  const ignoreVersion = useCallback(async app => {
    try {
      replaceApp(await api(`/apps/${app.id}/ignore`, { method: "POST", body: JSON.stringify({ version: app.latest_version }) }));
      toast("Ignored");
    } catch { toast("Failed", "error"); }
  }, [api, toast, replaceApp]);

  const exportApps = useCallback(async () => {
    try {
      const data = await api("/apps/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href = url; a.download = "vigil-export.json"; a.click();
      URL.revokeObjectURL(url);
      toast("Export downloaded!");
    } catch { toast("Export failed", "error"); }
  }, [api, toast]);

  /** Run a remote update through the app's agent host. */
  const triggerUpdate = useCallback(async app => {
    // Guard against duplicate clicks while this app is already updating
    if (updatingRef.current[app.id]) return;

    if (app.auto_update === "ask" || app.auto_update === "off") {
      const confirmed = window.confirm(
        `Update ${app.name}?\n\n${app.version} → ${app.latest_version}\n\nThis will update the compose file on the remote host and restart the service.`
      );
      if (!confirmed) return;
    }

    updatingRef.current[app.id] = true;
    setUpdatingApps(s => ({ ...s, [app.id]: true }));
    setUpdateError(null);
    toast(`Update started for ${app.name} — usually completes in under 2 minutes`, "info", 4000);

    try {
      const r = await api(`/apps/${app.id}/update`, { method: "POST" });
      replaceApp(r.app);
      toast(`${app.name} updated to ${r.to}`);
    } catch (e) {
      const msg = e.message || "Update failed";
      toast(msg, "error");
      setUpdateError({ app, message: msg });
    } finally {
      // Always clear the updating state — success or failure
      delete updatingRef.current[app.id];
      setUpdatingApps(s => { const n = { ...s }; delete n[app.id]; return n; });
    }
  }, [api, toast, replaceApp]);

  /** Trigger a full check run and wait (up to 90 s) for the scheduler to finish it. */
  const checkAll = useCallback(async () => {
    setCheckingAll(true);
    try {
      // We wait until last_run_finished_at is AFTER the moment of the click.
      const clickedAt = new Date().toISOString();
      await api("/check", { method: "POST" });
      const deadline = Date.now() + 90000;
      let done = false;
      let polls = 0;
      while (!done && Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 3000));
        polls++;
        try {
          const h = await api("/health");
          onSchedulerStatus?.(h.scheduler);
          const fin = h.scheduler?.last_run_finished_at;
          if (fin && fin > clickedAt) { done = true; break; }
          // Fallback for backends that don't report last_run_finished_at
          if (polls >= 3 && h.scheduler?.last_run_at && h.scheduler.last_run_at > clickedAt) {
            await new Promise(r => setTimeout(r, 5000));
            done = true; break;
          }
        } catch (_) {}
      }
      await loadApps();
      toast(done ? "Check complete!" : "Check timed out — reloaded.", done ? "success" : "info");
    } catch { toast("Failed", "error"); }
    finally { setCheckingAll(false); }
  }, [api, toast, loadApps, onSchedulerStatus]);

  return {
    apps, setApps, replaceApp, loading,
    loadApps, recategorize,
    checkingAll, checkAll, checkNow,
    isUpdating, triggerUpdate, updateError, setUpdateError,
    removeApp, clearAppIcon, snoozeApp, clearSnooze, ignoreVersion,
    exportApps,
  };
}
