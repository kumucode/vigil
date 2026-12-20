import React, { useState, useEffect } from "react";
import Icon from "../components/Icon";
import { copyText } from "../services/utils";

// ── UpdateErrorDialog ─────────────────────────────────────────────────────
// Shown when a remote update fails: the agent's error message plus a
// troubleshooting accordion with copy-ready commands. Extracted from App.jsx
// in v3.0 (it was an inline IIFE with three components re-created on every
// render, which is why the accordion state had to live in App).
//
//   updateError   { app, message } | null   (from hooks/useApps.js)
//   onClose()     dismiss
//   onRetry(app)  dismiss + trigger the update again
//   retrying      true while that app's update is in flight

function Cmd({ cmd, toast }) {
  return (
    <div className="cmd">
      <pre>{cmd}</pre>
      <button type="button" className="text-btn" title="Copy command"
        onClick={() => { copyText(cmd); toast("Copied", "info"); }}>Copy</button>
    </div>
  );
}

function Step({ n, title, cmd, expected, ifFailed, open, onToggle, C, toast }) {
  return (
    <div style={{
      background: open ? C.hover : C.card,
      border: `1px solid ${open ? C.accent + "66" : C.border}`,
      borderRadius: 9, marginBottom: 8, overflow: "hidden",
      transition: "border-color .18s, background .18s",
    }}>
      <button type="button" onClick={onToggle} aria-expanded={open}
        style={{
          width: "100%", display: "flex", alignItems: "center", gap: 10,
          padding: "10px 14px", cursor: "pointer",
          background: "none", border: "none", textAlign: "left",
        }}>
        <span style={{
          width: 22, height: 22, borderRadius: "50%", flexShrink: 0,
          background: open ? C.accent : C.surface,
          border: `1.5px solid ${open ? C.accent : C.border}`,
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          fontSize: 12, fontWeight: 700, lineHeight: 1,
          color: open ? C.onAccent : C.muted,
          transition: "all .18s",
        }}>{n}</span>
        <span style={{ fontSize: 13.5, fontWeight: 600, flex: 1, minWidth: 0, color: open ? C.text : C.muted, transition: "color .18s" }}>
          {title}
        </span>
        <span style={{ display: "inline-flex", flexShrink: 0, color: open ? C.accentText : C.muted,
          transition: "transform .2s", transform: open ? "rotate(180deg)" : "none" }}>
          <Icon name="chevronDown" size={14} strokeWidth={2.5}/>
        </span>
      </button>

      {open && (
        <div style={{ padding: "0 14px 12px" }}>
          <Cmd cmd={cmd} toast={toast}/>
          {expected && (
            <div style={{ fontSize: 12.5, color: C.success, marginTop: 7, lineHeight: 1.5 }}>
              <strong>Expected: </strong>{expected}
            </div>
          )}
          {ifFailed && (
            <div style={{ marginTop: 9, borderTop: `1px solid ${C.border}`, paddingTop: 9 }}>
              <div className="micro-label" style={{ color: C.danger, marginBottom: 2 }}>If failed</div>
              <Cmd cmd={ifFailed} toast={toast}/>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function UpdateErrorDialog({ updateError, onClose, onRetry, retrying, C, toast }) {
  // Which troubleshooting step is open (0 = all closed). Reset to the first
  // step each time a new error is shown.
  const [expanded, setExpanded] = useState(1);
  // Open the step most likely to matter for THIS error (folder/permission problems → step 3,
  // network problems → step 2, everything else → step 1).
  const firstStepFor = (msg) =>
    /compose file|install path|folder|permission|not allowed|cannot (read|open|modify)|Fix:/i.test(msg || "") ? 3
    : /offline|unreachable|timed out|connection|refused|resolve/i.test(msg || "") ? 2 : 1;
  useEffect(() => { if (updateError) setExpanded(firstStepFor(updateError.message)); }, [updateError]);

  if (!updateError) return null;

  const app         = updateError.app || {};
  const errMsg      = updateError.message || "Update failed";
  const agentIp     = app.host_ip   || "AGENT_IP";
  const agentPort   = app.host_port || "7777";
  const folder      = app.install_path || "/path/to/app";
  const composePath = `${folder}/docker-compose.yml`;
  const vigilUrl    = typeof window !== "undefined" ? window.location.origin : "http://VIGIL_ADDRESS";

  // Every command below is safe to run: nothing stops containers, deletes data or
  // assumes the agent's user name (vigil-setup reads it from the installation).
  const steps = [
    { title: "Check the agent service",
      cmd: "sudo vigil-setup --status",
      expected: "Service: active · Docker access: OK",
      ifFailed: "sudo systemctl restart vigil-agent\njournalctl -u vigil-agent -n 50 --no-pager\n\n# 'vigil-setup: command not found' means the agent is older than v2.1:\n# run step 6 (Upgrade) — it keeps your token and certificates." },
    { title: "Check the network path",
      cmd: `ping -c 3 ${agentIp}\ntimeout 3 bash -c '</dev/tcp/${agentIp}/${agentPort}' && echo "port open" || echo "port closed or blocked"`,
      expected: "Replies received · port open",
      ifFailed: `# ping fails → wrong IP (${agentIp}) or a firewall in between\n# port closed → the agent is not running, or a firewall blocks ${agentPort}:\nsudo ufw allow from <vigil-ip> to any port ${agentPort}` },
    { title: "Test folder access as the agent",
      cmd: `sudo vigil-setup --check ${folder}`,
      expected: "All good — every line has a ✓",
      ifFailed: "# The report names the exact problem and prints a 'Fix:' line — run that.\n# 'No compose file in …' → the install path in Vigil must be the folder that CONTAINS\n#   docker-compose.yml, not the app's data/config folder. Edit the app → Install path → Test access.\n# 'outside the allowed folders' → sudo vigil-setup --allow <folder>" },
    { title: "Give the agent access to the folder",
      cmd: `sudo vigil-setup ${folder}`,
      expected: "access granted · All good",
      ifFailed: "# Fixes nearly every 'permission denied'. Nothing is changed recursively and you stay the owner of your files.\n# On filesystems without ACL support install them for a cleaner result:\nsudo apt install acl    # then run the command above again" },
    { title: "Validate the compose file yourself",
      cmd: `docker compose -f ${composePath} config -q`,
      expected: "No output (the file loads without errors)",
      ifFailed: "# An error here is a problem in the compose file or its .env / env_file — fix it first.\n# 'permission denied' on .env → sudo vigil-setup " + folder },
    { title: "Upgrade the agent in place",
      cmd: `curl -fsSL ${vigilUrl}/agent/install.sh -o install.sh\nsudo bash install.sh        # choose [1] Upgrade`,
      expected: "Agent upgraded — same token, same certificates",
      ifFailed: "# Still failing? Remove the agent and install it again with fresh tokens\n# (Settings → Agents → Add host):\ncurl -fsSL " + vigilUrl + "/agent/uninstall.sh -o uninstall.sh && sudo bash uninstall.sh" },
  ];

  return (
    <div className="ov" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 580 }} role="dialog" aria-modal="true" aria-label="Update failed">
        <div className="modal-header">
          <div className="mt">Update failed{app.name ? ` — ${app.name}` : ""}</div>
          <button className="modal-close" onClick={onClose} title="Close" aria-label="Close"><Icon name="x" size={18}/></button>
        </div>

        <div className="err-inline" style={{ marginBottom: 18 }}>{errMsg}</div>

        <div className="micro-label" style={{ marginBottom: 10 }}>Resolution steps</div>
        {steps.map((s, i) => (
          <Step key={s.title} n={i + 1} {...s} C={C} toast={toast}
            open={expanded === i + 1}
            onToggle={() => setExpanded(expanded === i + 1 ? 0 : i + 1)}/>
        ))}

        <div className="warn-banner" style={{ marginTop: 10, marginBottom: 0 }}>
          Reinstalling the agent does not remove your application data. Vigil settings and tracked apps are stored on the Vigil server, not the agent.
        </div>

        <div className="ma">
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
          <button className="btn btn-primary" disabled={retrying} onClick={() => onRetry(app)}>
            {retrying ? "Retrying…" : "Retry update"}
          </button>
        </div>
      </div>
    </div>
  );
}
