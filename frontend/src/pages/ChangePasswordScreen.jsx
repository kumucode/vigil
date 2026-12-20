import { useState } from "react";
import AuthShell from "./AuthShell";
import { postChangePw } from "../services/api";

const FIELDS = [
  ["Current password",           "current", "current-password"],
  ["New password (min 8 chars)", "next",    "new-password"],
  ["Confirm new password",       "confirm", "new-password"],
];

/** Forced password change shown on first login (user.must_change_pw). */
export default function ChangePasswordScreen({ onDone, appName, appLogo, C }) {
  const [form, setForm]       = useState({ current: "", next: "", confirm: "" });
  const [error, setError]     = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async e => {
    e.preventDefault(); setError("");
    if (form.next !== form.confirm) { setError("Passwords do not match."); return; }
    if (form.next.length < 8)       { setError("Minimum 8 characters."); return; }
    setLoading(true);
    try {
      const r = await postChangePw({ current_password: form.current, new_password: form.next });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { setError(data.error || "Failed."); return; }
      onDone(data.user);
    } catch { setError("Network error."); }
    finally { setLoading(false); }
  };

  return (
    <AuthShell appName={appName} appLogo={appLogo} C={C} subtitle="Set a new password">
      <div className="warn-banner">
        <span>You're using the default password. Choose a new one to continue.</span>
      </div>
      <form onSubmit={submit}>
        {FIELDS.map(([label, key, ac], i) => (
          <div key={key} className="fg2" style={{ marginBottom: 14 }}>
            <label className="fl" htmlFor={`cpw-${key}`}>{label}</label>
            <input id={`cpw-${key}`} className="fi" type="password" value={form[key]} autoComplete={ac} autoFocus={i === 0}
              onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}/>
          </div>
        ))}
        {error && <div className="err-inline" role="alert">{error}</div>}
        <button type="submit" className="btn btn-primary" style={{ width: "100%", marginTop: 6 }}
          disabled={loading || !form.current || !form.next || !form.confirm}>
          {loading ? "Saving…" : "Set new password"}
        </button>
      </form>
    </AuthShell>
  );
}
