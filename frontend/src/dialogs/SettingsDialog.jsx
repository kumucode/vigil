import React from "react";
import Icon from "../components/Icon";
import NotificationsTab from "./settings/NotificationsTab";
import TelegramTab from "./settings/TelegramTab";
import AppearanceTab from "./settings/AppearanceTab";
import BrandingTab from "./settings/BrandingTab";
import SecurityTab from "./settings/SecurityTab";
import AgentsTab from "./settings/AgentsTab";
import SystemTab from "./settings/SystemTab";
import BackupCodesDialog from "./settings/BackupCodesDialog";

// ── SettingsDialog ────────────────────────────────────────────────────────
// Shell of the Settings workspace (modal==="settings"): header, sidebar
// navigation, footer actions. Each tab body lives in its own file under
// dialogs/settings/ (split in v3.0 — this file used to be 1,127 lines):
//
//   settingsTab       file                              sidebar label
//   "notifications"   settings/NotificationsTab.jsx     Notifications
//   "integrations"    settings/TelegramTab.jsx          Telegram
//   "appearance"      settings/AppearanceTab.jsx        Appearance
//   "branding"        settings/BrandingTab.jsx          Branding
//   "agents"          settings/AgentsTab.jsx            Agents
//   "security"        settings/SecurityTab.jsx          Security
//   "system"          settings/SystemTab.jsx            System
//   (TOTP flow)       settings/BackupCodesDialog.jsx    —
//
// All state stays owned by App.jsx and its hooks (useSettings, useAuth,
// useHostWizard); this shell forwards its whole props object to the tabs,
// and each tab destructures only what it needs.
const TABS = [
  ["notifications", "Notifications", "bell"],
  ["integrations",  "Telegram",      "mail"],
  ["appearance",    "Appearance",    "code"],
  ["branding",      "Branding",      "image"],
  ["agents",        "Agents",        "server"],
  ["security",      "Security",      "lock"],
  ["system",        "System",        "settings"],
];

// Tabs whose changes are applied through the shared "Save changes" button.
// Security / System / Agents act immediately through their own buttons.
export const SETTINGS_TABS_WITH_SAVE = new Set(["notifications", "integrations", "appearance", "branding"]);

export default function SettingsDialog(props) {
  const {
    open, onClose, api,
    settingsTab, setSettingsTab,
    settings, saveSettings,
    setShowChatId, tgTesting, setTgTesting, setTgTestMsg,
  } = props;

  if (!open) return <BackupCodesDialog {...props}/>;

  const selectTab = t => {
    setSettingsTab(t);
    if (t !== "integrations") { setShowChatId(false); setTgTesting("idle"); setTgTestMsg(""); }
  };

  const sendTelegramTest = async () => {
    setTgTesting("sending"); setTgTestMsg("Sending…");
    try {
      await api("/settings/test-telegram", { method: "POST", body: JSON.stringify({
        telegram_token:   settings.telegram_token   || undefined,
        telegram_chat_id: settings.telegram_chat_id || undefined,
      })});
      setTgTesting("ok"); setTgTestMsg("Test message sent! Check your Telegram.");
    } catch (e) {
      setTgTesting("error"); setTgTestMsg(e.message || "Failed to send test message.");
    }
    setTimeout(() => { setTgTesting("idle"); setTgTestMsg(""); }, 8000);
  };

  return (
    <>
      <div className="sw" onClick={e => e.target === e.currentTarget && onClose()}>
        <div className="sw-panel" role="dialog" aria-modal="true" aria-label="Settings">

          {/* ── Workspace header ── */}
          <div className="sw-header">
            <div className="sw-title">Settings</div>
            <button className="modal-close" style={{ position: "static" }}
              onClick={onClose} title="Close" aria-label="Close settings">
              <Icon name="x" size={18}/>
            </button>
          </div>

          {/* ── Body: sidebar + content ── */}
          <div className="sw-body">
            <nav className="sw-sidebar" aria-label="Settings navigation">
              {TABS.map(([t, label, icon]) => (
                <button key={t}
                  className={`sw-nav${settingsTab === t ? " on" : ""}`}
                  onClick={() => selectTab(t)}
                  aria-current={settingsTab === t ? "page" : undefined}>
                  <Icon name={icon} size={17}/>
                  {label}
                </button>
              ))}
            </nav>

            <div className="sw-content">
              {settingsTab === "notifications" && <NotificationsTab {...props}/>}
              {settingsTab === "integrations"  && <TelegramTab {...props}/>}
              {settingsTab === "appearance"    && <AppearanceTab {...props}/>}
              {settingsTab === "branding"      && <BrandingTab {...props}/>}
              {settingsTab === "security"      && <SecurityTab {...props}/>}
              {settingsTab === "agents"        && <AgentsTab {...props}/>}
              {settingsTab === "system"        && <SystemTab {...props}/>}
            </div>
          </div>

          {/* ── Workspace footer ── */}
          <div className="sw-footer">
            <button className="btn btn-secondary" onClick={onClose}>Close</button>
            {settingsTab === "integrations" && (
              <button className="btn btn-test"
                disabled={tgTesting === "sending"}
                title="Send a test message to your Telegram to verify the integration works"
                onClick={sendTelegramTest}>
                {tgTesting === "sending" ? "Sending…" : "Test notification"}
              </button>
            )}
            {SETTINGS_TABS_WITH_SAVE.has(settingsTab) && (
              <button className="btn btn-primary" onClick={saveSettings}>Save changes</button>
            )}
          </div>

        </div>
      </div>

      <BackupCodesDialog {...props}/>
    </>
  );
}
