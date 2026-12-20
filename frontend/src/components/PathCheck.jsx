import React, { useEffect, useState } from "react";
import Icon from "./Icon";

// ── PathCheck ────────────────────────────────────────────────────────────────
// "Test access" button + result panel for an install path. Asks the agent on
// the linked host (POST /hosts/:id/check-path) whether it can open the folder,
// find the compose file, read it, modify it, back it up and restart it — and
// when it cannot, shows WHICH step failed, the exact command that fixes it, and
// (when the agent could find them) the folders that probably are the right ones.
//
// Props:
//   api      auth.api wrapper (throws Error(message) on failure)
//   hostId   linked host id ("" / null when none)
//   path     the install path currently typed in the form
//   onPick   (folder) => void — applies a suggested folder to the form
//   C        design tokens
export default function PathCheck({ api, hostId, path, onPick, C }) {
  const [state, setState] = useState({ status: "idle" });   // idle | loading | done | error

  // A result is only valid for the path + host it was produced for.
  useEffect(() => { setState({ status: "idle" }); }, [hostId, path]);

  const trimmed  = (path || "").trim();
  const disabled = !hostId || !trimmed || state.status === "loading";
  const reason   = !hostId ? "Link a remote host first" : !trimmed ? "Enter an install path first" : "Ask the agent whether it can use this folder";

  const run = async () => {
    setState({ status: "loading" });
    try {
      const report = await api(`/hosts/${hostId}/check-path`, { method: "POST", body: JSON.stringify({ path: trimmed }) });
      setState({ status: "done", report });
    } catch (e) {
      setState({ status: "error", message: e.message || "Could not reach the agent." });
    }
  };

  const copy = (text) => { try { navigator.clipboard?.writeText(text); } catch (_) {} };

  const r = state.report;
  const mark = (s) => s === "ok" ? { icon: "check", color: C.success } : s === "fail" ? { icon: "x", color: C.danger } : { icon: "minus", color: C.muted };

  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="btn btn-test btn-sm" onClick={run} disabled={disabled} title={reason}>
          {state.status === "loading" ? "Testing…" : "Test access"}
        </button>
        {!hostId && <span className="fh" style={{ margin: 0 }}>Link a remote host to test this path.</span>}
      </div>

      {state.status === "error" && (
        <div className="err-inline" style={{ marginTop: 10, marginBottom: 0 }} role="alert">{state.message}</div>
      )}

      {r && (
        <div role="status" style={{
          marginTop: 10, padding: "10px 12px", borderRadius: 8, fontSize: 13, lineHeight: 1.5,
          background: r.ok ? `${C.success}14` : `${C.danger}10`,
          border: `1px solid ${r.ok ? C.success : C.danger}55`,
        }}>
          <div style={{ fontWeight: 700, marginBottom: r.checks?.length ? 6 : 0, color: r.ok ? C.success : C.danger }}>
            {r.ok ? "The agent can use this folder." : "The agent cannot use this folder yet."}
          </div>

          {r.checks?.length > 0 && (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {r.checks.map(c => {
                const m = mark(c.status);
                return (
                  <li key={c.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", color: c.status === "skipped" ? C.muted : C.text }}>
                    <span style={{ color: m.color, display: "flex", marginTop: 2, flexShrink: 0 }}><Icon name={m.icon} size={14} strokeWidth={2.6}/></span>
                    <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{c.label}</span>
                  </li>
                );
              })}
            </ul>
          )}

          {r.note && <p className="fh" style={{ marginTop: 8 }}>{r.note}</p>}

          {!r.ok && r.error && (
            <p style={{ margin: "8px 0 0", color: C.text, overflowWrap: "anywhere", whiteSpace: "pre-line" }}>{r.error}</p>
          )}

          {!r.ok && r.fix && (
            <div style={{ marginTop: 8 }}>
              <div className="micro-label" style={{ marginBottom: 4 }}>How to fix it</div>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                <pre style={{
                  flex: 1, minWidth: 0, margin: 0, padding: "8px 10px", borderRadius: 6, background: C.codeBg, color: C.codeText,
                  fontFamily: "var(--font-mono)", fontSize: 12.5, lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere",
                }}>{r.fix}</pre>
                <button type="button" className="btn btn-g btn-sm" onClick={() => copy(r.fix)} title="Copy the command" aria-label="Copy the command">
                  <Icon name="copy" size={14}/>
                </button>
              </div>
            </div>
          )}

          {!r.ok && r.candidates?.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="micro-label" style={{ marginBottom: 4 }}>Did you mean one of these?</div>
              {r.candidates.map(c => (
                <button type="button" key={c.path} className="btn btn-g btn-sm" onClick={() => onPick && onPick(c.path)}
                  style={{ display: "flex", width: "100%", justifyContent: "space-between", gap: 10, textAlign: "left", marginBottom: 4, height: "auto", padding: "7px 10px" }}
                  title={`Use ${c.path}`}>
                  <span style={{ fontFamily: "var(--font-mono)", overflowWrap: "anywhere", minWidth: 0 }}>{c.path}</span>
                  <span style={{ color: C.muted, flexShrink: 0, fontSize: 12 }}>{c.reason}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
