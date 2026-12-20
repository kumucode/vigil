import { useState, useEffect, useCallback } from "react";

/**
 * useHostWizard — remote-agent hosts list + all "Add host" wizard state.
 *
 * Extracted from App.jsx in v3.0. App.jsx spreads the returned object into
 * both <SettingsDialog> (Agents tab launches the wizard) and <HostWizard>,
 * so the names below are the prop names those components already expect.
 */
export function useHostWizard(api) {
  // Hosts list
  const [hosts, setHosts]                   = useState([]);
  // Wizard
  const [hostModal, setHostModal]           = useState(null);   // null | "add" | …
  const [activeHost, setActiveHost]         = useState(null);
  const [hostWizardStep, setHostWizardStep] = useState(1);
  const [hostForm, setHostForm]             = useState({ name: "", ip: "", port: "7777", allowed_base: "/home" });
  const [newToken, setNewToken]             = useState("");
  const [installToken, setInstallToken]     = useState("");
  const [decKey, setDecKey]                 = useState("");
  const [tokenExpiry, setTokenExpiry]       = useState(null);
  const [isPublicIp, setIsPublicIp]         = useState(false);
  // Connection test (Agents tab)
  const [hostTesting, setHostTesting]       = useState(false);
  const [hostTestMsg, setHostTestMsg]       = useState("");
  // Private CA health: null = unknown, true = ok, false = error
  const [caReady, setCaReady]               = useState(null);
  // Copy-feedback flags
  const [copiedCurl, setCopiedCurl]         = useState(false);
  const [copiedToken, setCopiedToken]       = useState(false);
  const [copiedInstall, setCopiedInstall]   = useState(false);
  const [copiedDecKey, setCopiedDecKey]     = useState(false);
  // Fingerprint verification
  const [userFingerprint, setUserFingerprint] = useState("");
  const [fpCompared, setFpCompared]         = useState(false);
  const [fpMatch, setFpMatch]               = useState(false);
  // Re-render once a second while an install token is counting down
  const [timerTick, setTimerTick]           = useState(0);

  const loadHosts = useCallback(async () => {
    try { setHosts(await api("/hosts")); } catch (_) {}
  }, [api]);

  /** Probe the private CA once (called when the Agents tab opens). */
  const checkCa = useCallback(() => {
    if (caReady !== null) return;
    api("/hosts/ca-fingerprint").then(() => setCaReady(true)).catch(() => setCaReady(false));
  }, [api, caReady]);

  useEffect(() => {
    if (!tokenExpiry) return;
    const iv = setInterval(() => setTimerTick(t => t + 1), 1000);
    return () => clearInterval(iv);
  }, [tokenExpiry]);

  return {
    hosts, setHosts, loadHosts,
    hostModal, setHostModal,
    activeHost, setActiveHost,
    hostWizardStep, setHostWizardStep,
    hostForm, setHostForm,
    newToken, setNewToken,
    installToken, setInstallToken,
    decKey, setDecKey,
    tokenExpiry, setTokenExpiry,
    isPublicIp, setIsPublicIp,
    hostTesting, setHostTesting,
    hostTestMsg, setHostTestMsg,
    caReady, checkCa,
    copiedCurl, setCopiedCurl,
    copiedToken, setCopiedToken,
    copiedInstall, setCopiedInstall,
    copiedDecKey, setCopiedDecKey,
    userFingerprint, setUserFingerprint,
    fpCompared, setFpCompared,
    fpMatch, setFpMatch,
    timerTick,
  };
}
