import React from "react";
import Icon from "../../components/Icon";
import { copyText } from "../../services/utils";

// ── BackupCodesDialog ───────────────────────────────────────────────────────────────
// One-time reveal of TOTP backup codes (opened from the Security tab's 2FA flow).
// Extracted from dialogs/SettingsDialog.jsx in v3.0.
export default function BackupCodesDialog(props) {
  const {
    C, toast, backupCodes, setBackupCodes,
  } = props;
  if (!backupCodes) return null;
  return (
    <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",display:"flex",
      alignItems:"center",justifyContent:"center",zIndex:3000,padding:20}}>
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:18,
        padding:"32px 28px",width:"100%",maxWidth:420,animation:"su .2s ease"}}>
        <div style={{fontSize:18,fontWeight:700,marginBottom:8,color:C.text,textAlign:"center",display:"flex",alignItems:"center",justifyContent:"center",gap:8}}><Icon name="key" size={18}/>Save Your Backup Codes</div>
        <div style={{fontSize:12,color:C.caution,marginBottom:16,lineHeight:1.6,background:C.caution+"18",
          border:`1px solid ${C.caution}44`,borderRadius:8,padding:"8px 12px",textAlign:"center"}}>
          <strong>Store these somewhere safe.</strong> Each code can only be used once to sign in if you lose access to your authenticator. They will not be shown again.
        </div>
        <div style={{background:C.codeBg,border:`1px solid ${C.border}`,borderRadius:10,padding:"12px 16px",marginBottom:16}}>
          {backupCodes.map((code,i)=>(
            <div key={i} style={{display:"flex",alignItems:"center",justifyContent:"space-between",
              padding:"5px 0",borderBottom:i<backupCodes.length-1?`1px solid ${C.border}`:"none"}}>
              <code style={{fontSize:14,letterSpacing:"0.12em",color:C.codeText,fontFamily:"var(--font-mono)"}}>{code}</code>
              <span style={{fontSize:11.5,color:C.muted,marginLeft:12}}>#{i+1}</span>
            </div>
          ))}
        </div>
        <div style={{display:"flex",gap:8,justifyContent:"center",flexWrap:"wrap"}}>
          <button className="btn btn-g" onClick={()=>{
            const lines = ["Vigil 2FA Backup Codes","=".repeat(30),...backupCodes.map((c,i)=>`${i+1}. ${c}`),"","Each code can only be used once."];
            const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([lines.join("\n")],{type:"text/plain"}));
            a.download="vigil-backup-codes.txt"; a.click();
          }}><Icon name="download" size={13}/> Download</button>
          <button className="btn btn-g" style={{display:"flex",alignItems:"center",gap:6}} onClick={()=>{
            copyText(backupCodes.map((c,i)=>`${i+1}. ${c}`).join("\n"));
            toast("Copied to clipboard");
          }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            Copy all</button>
          <button className="btn btn-w btn-confirm-save" onClick={()=>setBackupCodes(null)}><Icon name="check" size={13}/> Saved</button>
        </div>
      </div>
    </div>
  );
}
