import { useState } from "react";
import AuthShell from "./AuthShell";
import { postLogin, postTotpLogin, postTotpBackup } from "../services/api";

export default function LoginScreen({ onLogin, appName, appLogo, C }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError]       = useState("");
  const [loading, setLoading]   = useState(false);
  const [totpStep, setTotpStep] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);

  const submit = async e => {
    e.preventDefault(); setLoading(true); setError("");
    try {
      const r = await postLogin({ username, password });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { setError(data.error || "Login failed."); return; }
      if (data.totp_required) { setTotpStep(true); return; }
      onLogin(data.user);
    } catch { setError("Network error — is the server running?"); }
    finally { setLoading(false); }
  };

  const submitTotp = async e => {
    e.preventDefault(); setLoading(true); setError("");
    const send = useBackup ? postTotpBackup : postTotpLogin;
    try {
      const r = await send({ code: totpCode });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { setError(data.error || "Invalid code."); setTotpCode(""); return; }
      onLogin(data.user);
    } catch { setError("Network error."); }
    finally { setLoading(false); }
  };

  const totpIncomplete = useBackup ? totpCode.replace(/-/g, "").length !== 10 : totpCode.length !== 6;
  const backToLogin = () => { setTotpStep(false); setTotpCode(""); setError(""); setUseBackup(false); };

  return (
    <AuthShell appName={appName} appLogo={appLogo} C={C}
      subtitle={totpStep ? "Two-factor authentication" : "Sign in to continue"}>
      {!totpStep ? (
        <form onSubmit={submit}>
          <div className="fg2" style={{ marginBottom: 14 }}>
            <label className="fl" htmlFor="login-user">Username</label>
            <input id="login-user" className="fi" value={username} onChange={e => setUsername(e.target.value)} autoFocus
              placeholder="admin" autoComplete="username" autoCapitalize="none" spellCheck={false}/>
          </div>
          <div className="fg2">
            <label className="fl" htmlFor="login-pass">Password</label>
            <input id="login-pass" className="fi" type="password" value={password} onChange={e => setPassword(e.target.value)}
              placeholder="••••••••" autoComplete="current-password"/>
          </div>
          {error && <div className="err-inline" role="alert">{error}</div>}
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }}
            disabled={loading || !username || !password}>
            {loading ? "Signing in…" : "Sign in"}
          </button>
          <p className="fh" style={{ textAlign: "center", marginTop: 16 }}>
            First run? The default login is <code className="code-chip">admin</code> / <code className="code-chip">admin</code>.
          </p>
        </form>
      ) : (
        <form onSubmit={submitTotp}>
          <p style={{ textAlign: "center", marginBottom: 18, fontSize: 13.5, color: C.muted, lineHeight: 1.6 }}>
            {useBackup
              ? <>Enter one of your <strong style={{ color: C.text }}>backup codes</strong> to sign in.</>
              : <>Open your authenticator app and enter the 6-digit code for <strong style={{ color: C.text }}>{appName || "Vigil"}</strong>.</>}
          </p>
          <div className="fg2">
            <label className="fl" htmlFor="login-code">{useBackup ? "Backup code" : "Authenticator code"}</label>
            {useBackup
              ? <input id="login-code" className="fi" value={totpCode}
                  onChange={e => setTotpCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 11))}
                  autoFocus placeholder="XXXXX-XXXXX" autoComplete="off"
                  style={{ textAlign: "center", fontSize: 18, letterSpacing: "0.15em" }}/>
              : <input id="login-code" className="fi" value={totpCode}
                  onChange={e => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  autoFocus placeholder="000000" autoComplete="one-time-code" inputMode="numeric"
                  style={{ textAlign: "center", fontSize: 24, letterSpacing: "0.3em" }}/>}
          </div>
          {error && <div className="err-inline" role="alert">{error}</div>}
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={loading || totpIncomplete}>
            {loading ? "Verifying…" : "Sign in"}
          </button>
          <button type="button" className="btn btn-g" style={{ width: "100%", marginTop: 8 }}
            onClick={() => { setUseBackup(u => !u); setTotpCode(""); setError(""); }}>
            {useBackup ? "← Use authenticator app instead" : "Use a backup code instead"}
          </button>
          <button type="button" className="text-btn" style={{ width: "100%", marginTop: 8, fontSize: 13, padding: 8 }}
            onClick={backToLogin}>
            ← Back to login
          </button>
        </form>
      )}
    </AuthShell>
  );
}
