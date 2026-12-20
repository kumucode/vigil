import React from "react";
import Tooltip from "../../components/Tooltip";

// ── SecurityTab ───────────────────────────────────────────────────────────────
// Security tab — change username / password, TOTP two-factor setup and backup codes.
// Extracted from dialogs/SettingsDialog.jsx in v3.0. Receives the same props
// object as SettingsDialog (state stays owned by App.jsx and its hooks).
export default function SecurityTab(props) {
  const {
    C, api, toast, currentUser, setCurrentUser, cuForm, setCuForm, cuError,
    submitChangeUsername, cpForm, setCpForm, cpError, submitChangePw, regenPw, setRegenPw,
    totpError, setTotpError, totpDisablePw, setTotpDisablePw, totpLoading, setTotpLoading,
    totpSetup, setTotpSetup, totpConfirmCode, setTotpConfirmCode, setBackupCodes,
  } = props;
  return (
    <>
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:20,marginBottom:16}}>
        <div style={{fontSize:14,fontWeight:700,color:C.text,marginBottom:14,lineHeight:1.45}}>Change Username</div>
        <form onSubmit={submitChangeUsername}>
          <div className="fg2">
            <label className="fl">New Username</label>
            <input className="fi" placeholder="e.g. john" value={cuForm.new_username}
              onChange={e=>setCuForm(f=>({...f,new_username:e.target.value}))}/>
          </div>
          <div className="fg2">
            <label className="fl">Current Password (to confirm)</label>
            <input className="fi" type="password" value={cuForm.current_password}
              onChange={e=>setCuForm(f=>({...f,current_password:e.target.value}))}/>
          </div>
          {cuError&&<div className="err-inline">{cuError}</div>}
          <button type="submit" className="btn btn-g btn-warn-hover" disabled={!cuForm.new_username||!cuForm.current_password}>Change Username</button>
        </form>
      </div>
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:20}}>
        <div style={{fontSize:14,fontWeight:700,color:C.text,marginBottom:14,lineHeight:1.45}}>Change Password</div>
        <form onSubmit={submitChangePw}>
          {[["Current password","current","current-password"],
            ["New password (min 8 chars)","next","new-password"],
            ["Confirm new password","confirm","new-password"]].map(([label,key,ac])=>(
            <div className="fg2" key={key}>
              <label className="fl">{label}</label>
              <input className="fi" type="password" autoComplete={ac}
                value={cpForm[key]} onChange={e=>setCpForm(f=>({...f,[key]:e.target.value}))}/>
            </div>
          ))}
          {cpError&&<div className="err-inline">{cpError}</div>}
          <button type="submit" className="btn btn-g btn-warn-hover" disabled={!cpForm.current||!cpForm.next||!cpForm.confirm}>
            Change Password
          </button>
        </form>
      </div>
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:20,marginTop:16}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4}}>
          <div style={{fontSize:14,fontWeight:700,color:C.text,lineHeight:1.45}}>Two-Factor Authentication</div>
          <span style={{fontSize:12,fontWeight:700,padding:"2px 8px",borderRadius:20,
            background:currentUser?.totp_enabled?C.success+"21":C.muted+"22",
            color:currentUser?.totp_enabled?C.success:C.muted}}>
            {currentUser?.totp_enabled ? "ENABLED" : "DISABLED"}
          </span>
        </div>

        {/* ══ TOTP enabled: backup codes + disable ══ */}
        {currentUser?.totp_enabled && !totpSetup && (
          <div>
            <div style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:8,padding:12,marginBottom:14}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:6}}>
                <span style={{fontSize:12,fontWeight:700,color:C.text,display:"flex",alignItems:"center",gap:6}}>
                  Backup Codes
                  <Tooltip C={C} text="Use a backup code to sign in if you lose access to your authenticator app. Each code can only be used once.">
                    <span style={{fontSize:13,color:C.muted,cursor:"help"}}>ⓘ</span>
                  </Tooltip>
                </span>
                <span style={{fontSize:12,color:currentUser?.has_backup_codes?C.success:C.caution}}>
                  {currentUser?.has_backup_codes ? "" : "None generated"}
                </span>
              </div>
              <div className="fg2" style={{marginBottom:0}}>
                <label className="fl">Password (to generate new codes)</label>
                <input className="fi" type="password" value={regenPw}
                  onChange={e=>{setRegenPw(e.target.value);setTotpError("");}}
                  placeholder="Your password"/>
              </div>
              {totpError&&!totpDisablePw&&<div className="err-inline">{totpError}</div>}
              <button className="btn btn-g" style={{marginTop:8}} disabled={!regenPw||totpLoading}
                onClick={async()=>{
                  setTotpLoading(true); setTotpError("");
                  try {
                    const r = await api("/auth/totp/regenerate",{method:"POST",body:JSON.stringify({password:regenPw})});
                    setBackupCodes(r.backup_codes); setRegenPw(""); toast("New backup codes generated");
                  } catch(e){ setTotpError(e.message||"Failed"); }
                  finally{ setTotpLoading(false); }
                }}>
                {totpLoading?"Generating...":"Generate New Backup Codes"}
              </button>
            </div>
            <p style={{fontSize:13,color:C.muted,marginBottom:8}}>To disable two-factor authentication, enter your current password.</p>
            <div style={{display:"flex",gap:8,alignItems:"flex-end"}}>
              <div style={{flex:1}}>
                <input className="fi" type="password" value={totpDisablePw}
                  onChange={e=>{setTotpDisablePw(e.target.value);setTotpError("");}}
                  placeholder="Your password"/>
              </div>
              <button className="btn btn-g btn-danger-hover" disabled={!totpDisablePw||totpLoading}
                style={{flexShrink:0,whiteSpace:"nowrap"}}
                onClick={async()=>{
                  setTotpLoading(true); setTotpError("");
                  try {
                    const r = await api("/auth/totp",{method:"DELETE",body:JSON.stringify({password:totpDisablePw})});
                    setCurrentUser(r.user); setTotpDisablePw(""); setRegenPw(""); toast("2FA disabled","info");
                  } catch(e){ setTotpError(e.message||"Failed"); }
                  finally{ setTotpLoading(false); }
                }}>
                {totpLoading?"Disabling...":"Disable 2FA"}
              </button>
            </div>
            {totpError&&totpDisablePw&&<div className="err-inline">{totpError}</div>}
          </div>
        )}

        {/* ── TOTP disabled: start setup ── */}
        {!currentUser?.totp_enabled && !totpSetup && (
          <div>
            <button className="btn btn-primary" disabled={totpLoading}
              onClick={async()=>{
                setTotpLoading(true); setTotpError(""); setTotpConfirmCode("");
                try {
                  const r = await api("/auth/totp/setup",{method:"POST"});
                  setTotpSetup(r);
                } catch(e){ setTotpError(e.message||"Failed to start setup"); }
                finally{ setTotpLoading(false); }
              }}>
              {totpLoading?"Starting…":"Enable Two-Factor Authentication"}
            </button>
            {totpError&&<div className="err-inline" style={{marginTop:8}}>{totpError}</div>}
          </div>
        )}

        {/* ── TOTP setup wizard ── */}
        {totpSetup && (
          <div>
            <div style={{marginBottom:16}}>
              <p style={{fontSize:13,color:C.muted,marginBottom:12,lineHeight:1.6}}>
                Scan the QR code below with your authenticator app, or enter the secret key manually. Then enter the 6-digit code to confirm.
              </p>
              <div style={{display:"flex",justifyContent:"center",marginBottom:14}}>
                {totpSetup.svg
                  ? <div style={{background:"#ffffff",padding:12,borderRadius:10,display:"inline-flex",boxShadow:"0 0 0 1px #ddd"}}>
                      <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(totpSetup.svg)}`}
                        alt="TOTP QR Code" width={168} height={168}
                        style={{display:"block"}}/>
                    </div>
                  : <div style={{width:180,height:180,background:"#eee",borderRadius:8,
                      display:"flex",alignItems:"center",justifyContent:"center",
                      fontSize:12,color:"#888"}}>QR unavailable — use manual key</div>
                }
              </div>
              <div style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:8,
                padding:"10px 14px",marginBottom:14,textAlign:"center"}}>
                <div style={{fontSize:11.5,color:C.muted,marginBottom:4,textTransform:"uppercase",letterSpacing:".6px"}}>Manual key</div>
                <code style={{fontSize:13,color:C.text,letterSpacing:"0.15em",wordBreak:"break-all"}}>
                  {totpSetup.secret.match(/.{1,4}/g).join(" ")}
                </code>
              </div>
            </div>
            <div className="fg2">
              <label className="fl">Confirm code from your app</label>
              <input className="fi" value={totpConfirmCode} inputMode="numeric"
                onChange={e=>{ setTotpConfirmCode(e.target.value.replace(/\D/g,"").slice(0,6)); setTotpError(""); }}
                placeholder="000000" maxLength={6}
                style={{letterSpacing:"0.25em",fontSize:18,textAlign:"center"}}/>
            </div>
            {totpError&&<div className="err-inline">{totpError}</div>}
            <div style={{display:"flex",gap:10,marginTop:4}}>
              <button className="btn btn-primary" disabled={totpConfirmCode.length!==6||totpLoading}
                onClick={async()=>{
                  setTotpLoading(true); setTotpError("");
                  try {
                    const r = await api("/auth/totp/confirm",{method:"POST",body:JSON.stringify({code:totpConfirmCode})});
                    setCurrentUser(r.user); setTotpSetup(null); setTotpConfirmCode(""); if(r.backup_codes) setBackupCodes(r.backup_codes); toast("2FA enabled! 🎉");
                  } catch(e){ setTotpError(e.message||"Invalid code"); setTotpConfirmCode(""); }
                  finally{ setTotpLoading(false); }
                }}>
                {totpLoading?"Verifying…":"Activate 2FA"}
              </button>
              <button className="btn btn-g btn-cancel"
                onClick={()=>{ setTotpSetup(null); setTotpConfirmCode(""); setTotpError(""); }}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
