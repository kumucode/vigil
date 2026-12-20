import BrandLogo from "../components/BrandLogo";

/**
 * AuthShell — shared frame for the pre-login screens (LoginScreen,
 * ChangePasswordScreen): centred card with the logo, app name and a
 * subtitle. Added in v3.0 so both screens use the same logo as the topbar.
 */
export default function AuthShell({ appName, appLogo, subtitle, C, children }) {
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
      background: C.bg, padding: 20 }}>
      <div style={{ width: "100%", maxWidth: 400, background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 16, padding: "32px 30px 28px", animation: "su .25s ease",
        boxShadow: `0 16px 48px ${C.shadow}` }}>
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 12, color: C.accentText }}>
            {appLogo
              ? <img src={appLogo} alt={appName || "Vigil"} style={{ height: 88, width: "auto", maxWidth: "100%", objectFit: "contain", display: "block" }}/>
              : <BrandLogo height={88} alt={appName || "Vigil"}/>}
          </div>
          <h1 style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 24, lineHeight: 1.3,
            color: C.accentText, margin: 0, overflowWrap: "anywhere" }}>
            {appName || "Vigil"}
          </h1>
          {subtitle && <div style={{ fontSize: 13.5, color: C.muted, marginTop: 4, lineHeight: 1.5 }}>{subtitle}</div>}
        </div>
        {children}
      </div>
    </div>
  );
}
