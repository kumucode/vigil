import React from "react";
import ChannelPill, { CHANNEL_META } from "../../components/ChannelPill";

// ── SystemTab ───────────────────────────────────────────────────────────────
// System tab — check interval, scheduler status, unattended updates, registry channel reference.
// Extracted from dialogs/SettingsDialog.jsx in v3.0. Receives the same props
// object as SettingsDialog (state stays owned by App.jsx and its hooks).
export default function SystemTab(props) {
  const {
    C, settings, setSettings, schedulerStatus,
  } = props;
  return (
    <>
      <div className="fg2">
        <label className="fl">Check interval (hours)</label>
        <input className="fi" type="number" min="1" max="168" value={settings.check_interval_hours}
          onChange={e=>setSettings(s=>({...s,check_interval_hours:e.target.value}))}/>
        <p className="fh">Changes take effect immediately — no restart needed.</p>
      </div>

      {/* ── Unattended updates ── */}
      <div className="fg2">
        <label className="fl">Unattended updates</label>
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
          padding:"18px 20px"}}>

          <p style={{margin:"0 0 16px",fontSize:13,color:C.muted,lineHeight:1.65}}>
            Applies updates automatically after each scan for apps whose
            Auto-update mode is set to <strong style={{color:C.text}}>Auto</strong> or{" "}
            <strong style={{color:C.text}}>Silent</strong>. This restarts
            containers on your remote hosts without asking, so it is off by default.
          </p>

          {/* Master switch */}
          <label style={{display:"flex",alignItems:"flex-start",gap:11,cursor:"pointer",
            padding:"10px 0",borderTop:`1px solid ${C.border}`}}>
            <input type="checkbox" style={{marginTop:3,width:16,height:16,flexShrink:0,cursor:"pointer"}}
              checked={String(settings.auto_update_enabled)==="true"}
              onChange={e=>setSettings(s=>({...s,auto_update_enabled:e.target.checked?"true":"false"}))}/>
            <span>
              <span style={{display:"block",fontSize:13.5,fontWeight:600,color:C.text,lineHeight:1.6}}>
                Enable unattended updates
              </span>
              <span style={{display:"block",fontSize:12.5,color:C.muted,lineHeight:1.6,paddingBottom:".1em"}}>
                Master switch. While this is off, per-app Auto/Silent settings do nothing.
              </span>
            </span>
          </label>

          {/* Dry run */}
          <label style={{display:"flex",alignItems:"flex-start",gap:11,
            cursor:String(settings.auto_update_enabled)==="true"?"pointer":"not-allowed",
            padding:"10px 0",borderTop:`1px solid ${C.border}`,
            opacity:String(settings.auto_update_enabled)==="true"?1:.5}}>
            <input type="checkbox" style={{marginTop:3,width:16,height:16,flexShrink:0}}
              disabled={String(settings.auto_update_enabled)!=="true"}
              checked={String(settings.auto_update_dry_run)==="true"}
              onChange={e=>setSettings(s=>({...s,auto_update_dry_run:e.target.checked?"true":"false"}))}/>
            <span>
              <span style={{display:"block",fontSize:13.5,fontWeight:600,color:C.text,lineHeight:1.6}}>
                Dry run — simulate only
              </span>
              <span style={{display:"block",fontSize:12.5,color:C.muted,lineHeight:1.6,paddingBottom:".1em"}}>
                Logs what would be updated without touching anything. Leave this
                on for one scan cycle, check the logs, then turn it off.
              </span>
            </span>
          </label>

          {/* Cap */}
          <div style={{padding:"12px 0 2px",borderTop:`1px solid ${C.border}`,
            opacity:String(settings.auto_update_enabled)==="true"?1:.5}}>
            <div style={{fontSize:13.5,fontWeight:600,color:C.text,marginBottom:4,lineHeight:1.6}}>
              Maximum updates per scan
            </div>
            <div style={{fontSize:12.5,color:C.muted,lineHeight:1.6,marginBottom:10}}>
              Bounds the blast radius. Anything over the limit waits for the next scan.
            </div>
            <input className="fi" type="number" min="1" max="50" style={{maxWidth:140}}
              disabled={String(settings.auto_update_enabled)!=="true"}
              value={settings.auto_update_max_per_run}
              onChange={e=>setSettings(s=>({...s,auto_update_max_per_run:e.target.value}))}/>
          </div>

          {/* Live state banner */}
          {String(settings.auto_update_enabled)==="true" && (
            <div style={{marginTop:14,padding:"11px 14px",borderRadius:9,fontSize:12.5,
              lineHeight:1.6,
              background: String(settings.auto_update_dry_run)==="true"
                ? C.warning+"1f" : C.danger+"1f",
              border: `1px solid ${String(settings.auto_update_dry_run)==="true"
                ? C.warning+"4d" : C.danger+"4d"}`,
              color: String(settings.auto_update_dry_run)==="true" ? C.warning : C.danger,
              fontWeight:600}}>
              {String(settings.auto_update_dry_run)==="true"
                ? "Dry run active — updates are simulated and logged, nothing is changed."
                : "Live — containers on your remote hosts will be updated and restarted automatically."}
            </div>
          )}
        </div>
      </div>
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:9,padding:"13px 14px",marginBottom:14}}>
        <div style={{fontSize:12,fontWeight:700,textTransform:"uppercase",letterSpacing:".8px",color:C.muted,marginBottom:14}}>Scheduler Status</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
          {[["Running",schedulerStatus?.running?"Yes":"No"],
            ["Last run",schedulerStatus?.last_run_at||"Never"],
            ["Status",schedulerStatus?.last_run_ok===false?"Errors":schedulerStatus?.last_run_ok?"OK":"—"],
            ["Next run",schedulerStatus?.next_run_at||"Unknown"]].map(([k,v])=>(
            <div key={k}>
              <div style={{fontSize:11.5,color:C.muted,fontWeight:700,textTransform:"uppercase",letterSpacing:".6px",marginBottom:4}}>{k}</div>
              <div style={{fontFamily:"var(--font-mono)",fontSize:12,wordBreak:"break-all",color:C.text,marginTop:2}}>{v}</div>
            </div>
          ))}
        </div>
      </div>
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:9,padding:"13px 14px"}}>
        <div style={{fontSize:12,fontWeight:700,textTransform:"uppercase",letterSpacing:".8px",color:C.muted,marginBottom:10}}>Detection Channels</div>
        {Object.entries(CHANNEL_META).map(([k,m])=>(
          <div key={k} style={{display:"flex",alignItems:"flex-start",gap:10,marginBottom:9}}>
            <ChannelPill channel={k}/>
            <div style={{fontSize:13,color:C.muted,lineHeight:1.5,flex:1}}>{m.desc}</div>
          </div>
        ))}
      </div>
    </>
  );
}
