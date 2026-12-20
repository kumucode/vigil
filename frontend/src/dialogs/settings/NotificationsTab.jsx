import React from "react";
import Icon from "../../components/Icon";
import Tooltip from "../../components/Tooltip";
import TzSelect from "../../components/TzSelect";

// ── NotificationsTab ───────────────────────────────────────────────────────────────
// Notifications tab — schedule mode, scan summary toggle, message template + live preview.
// Extracted from dialogs/SettingsDialog.jsx in v3.0. Receives the same props
// object as SettingsDialog (state stays owned by App.jsx and its hooks).
export default function NotificationsTab(props) {
  const {
    C, settings, setSettings, telegramSet,
  } = props;
  return (
    <>
      {/* ── Schedule mode selector ──────────────────────────────── */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
        padding:"18px 20px",marginBottom:20}}>
        <div style={{fontSize:14,fontWeight:700,color:C.text,marginBottom:14,lineHeight:1.45}}>Notification Schedule</div>
        <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
          {[
            {v:"immediate", label:"Immediate", desc:"One per update"},
            {v:"interval",  label:"Batched",   desc:"Grouped digest"},
            {v:"daily",     label:"Daily",     desc:"Once per day"},
            {v:"weekly",    label:"Weekly",    desc:"Custom schedule"},
          ].map(({v,label,desc})=>{
            const sel = settings.digest_mode===v;
            return (
              <button type="button" key={v} className={`opt-btn${sel?" on":""}`} aria-pressed={sel}
                    style={{minWidth:104}}
                    onClick={()=>setSettings(s=>({...s,digest_mode:v}))}>
                    {label}
                    <small>{desc}</small>
                  </button>
            );
          })}
        </div>

        {/* Interval hours */}
        {settings.digest_mode==="interval" && (
          <div style={{marginTop:16,paddingTop:16,borderTop:`1px solid ${C.border}`}}>
            <div style={{fontSize:12.5,fontWeight:600,color:C.muted,marginBottom:8}}>Send every</div>
            <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
              {[1,2,3,4,6,8,12].map(h=>{
                const sel = settings.digest_interval_hours===String(h);
                return (
                  <button type="button" key={h} className={`opt-btn${sel?" on":""}`} aria-pressed={sel}
                        onClick={()=>setSettings(s=>({...s,digest_interval_hours:String(h)}))}>
                        {h===1?"1 hour":`${h} hours`}
                      </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Daily time + tz */}
        {settings.digest_mode==="daily" && (
          <div style={{marginTop:16,paddingTop:16,borderTop:`1px solid ${C.border}`}}>
            <div style={{fontSize:12.5,fontWeight:600,color:C.muted,marginBottom:8}}>Time and timezone</div>
            <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
              <input type="time" value={settings.digest_time||"09:00"}
                onChange={e=>setSettings(s=>({...s,digest_time:e.target.value}))}
                style={{background:C.input,border:`1px solid ${C.border}`,borderRadius:7,
                  color:C.text,padding:"7px 12px",fontFamily:"var(--font-mono)",
                  fontSize:13,outline:"none",cursor:"pointer",lineHeight:1.5}}/>
              <TzSelect value={settings.digest_timezone||"UTC"}
                onChange={v=>setSettings(s=>({...s,digest_timezone:v}))}
                inputStyle={{background:C.input,border:`1px solid ${C.border}`,borderRadius:7,
                  color:C.text,padding:"7px 12px",fontSize:12,lineHeight:1.5}}/>
            </div>
          </div>
        )}

        {/* Weekly days grid + time */}
        {settings.digest_mode==="weekly" && (
          <div style={{marginTop:16,paddingTop:16,borderTop:`1px solid ${C.border}`}}>
            <div style={{fontSize:12.5,fontWeight:600,color:C.muted,marginBottom:8}}>Days</div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(7,minmax(0,1fr))",gap:6,maxWidth:520}}>
              {["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((d,i)=>{
                const sel=(settings.digest_day||"").split(",").map(s=>s.trim()).includes(String(i));
                return (
                  <button type="button" key={i} className={`opt-btn${sel?" on":""}`} aria-pressed={sel}
                        style={{padding:"7px 4px"}}
                        onClick={()=>setSettings(s=>{
                      const days=new Set((s.digest_day||"").split(",").map(x=>x.trim()).filter(Boolean));
                      if(days.has(String(i)))days.delete(String(i));else days.add(String(i));
                      return {...s,digest_day:[...days].sort().join(",")};
                    })}>{d}</button>
                );
              })}
            </div>
            <div style={{fontSize:12.5,fontWeight:600,color:C.muted,marginTop:14,marginBottom:8}}>Time and timezone</div>
            <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
              <input type="time" value={settings.digest_time||"09:00"}
                onChange={e=>setSettings(s=>({...s,digest_time:e.target.value}))}
                style={{background:C.input,border:`1px solid ${C.border}`,borderRadius:7,
                  color:C.text,padding:"7px 12px",fontFamily:"var(--font-mono)",
                  fontSize:13,outline:"none",cursor:"pointer",lineHeight:1.5}}/>
              <TzSelect value={settings.digest_timezone||"UTC"}
                onChange={v=>setSettings(s=>({...s,digest_timezone:v}))}
                inputStyle={{background:C.input,border:`1px solid ${C.border}`,borderRadius:7,
                  color:C.text,padding:"7px 12px",fontSize:12,lineHeight:1.5}}/>
            </div>
          </div>
        )}

      </div>

      {/* ── Notification Summary — dedicated box below schedule ── */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
        padding:"18px 20px",marginBottom:20}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16}}>
          <div>
            <div style={{fontSize:14,fontWeight:700,color:C.text,lineHeight:1.5,marginBottom:4}}>
              Notification Summary
            </div>
            <div style={{fontSize:13,color:C.muted,lineHeight:1.6}}>
              After each check run, send a Telegram summary with outdated, up-to-date, and error counts.
            </div>
          </div>
          <button type="button" role="switch" aria-checked={settings.scan_summary_notify==="on"}
              aria-label="Send a summary after each check run"
              className={`switch${settings.scan_summary_notify==="on"?" on":""}`}
              onClick={()=>setSettings(s=>({...s,scan_summary_notify:s.scan_summary_notify==="on"?"off":"on"}))}/>
        </div>
        {settings.scan_summary_notify==="on" && (!telegramSet || !settings.telegram_chat_id) && (
          <div className="warn-banner" style={{marginTop:12,lineHeight:1.55}}>
            Telegram is not configured — go to the <strong>Telegram</strong> tab to add your Bot Token and Chat ID.
          </div>
        )}
      </div>

      {/* ── Message Template ────────────────────────────────────── */}
      {(()=>{
        const isImmediate = settings.digest_mode === "immediate";
        const tmplKey   = isImmediate ? "notify_template"  : "digest_template";
        const tmplVal   = isImmediate ? (settings.notify_template||"") : (settings.digest_template||"");
        const tmplPlaceholder = isImmediate
          ? `🐳 *Update: {name}*\nCurrent: \`{version}\`  →  Latest: \`{latest}\`\nBump: \`{bump_type}\` · Source: {channel}\n\`{image}\``
          : `🐿️ *Vigil — {count} update(s) available*\n\n{list}\n\n_{date}_`;
        const varsTip = isImmediate
          ? "Variables: {name} {image} {version} {latest} {bump_type} {channel}. Markdown supported."
          : "Variables: {count} {list} {names} {date}. Markdown supported.";
        // Escape first: the template is user text and is injected as HTML below.
          const esc = t => t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
          const renderMd = t => esc(t)
            .replace(/\*([^*\n]+)\*/g,"<strong>$1</strong>")
            .replace(/_([^_\n]+)_/g,"<em>$1</em>")
            .replace(/`([^`\n]+)`/g,'<code class="code-chip">$1</code>');
        let preview = "";
        if (isImmediate) {
          const tmpl = tmplVal || tmplPlaceholder;
          const s = {name:"Audiobookshelf",image:"advplyr/audiobookshelf",version:"2.35.0",latest:"2.35.1",bump_type:"patch",channel:"ghcr.io"};
          preview = tmpl.replace(/\{name\}/g,s.name).replace(/\{image\}/g,s.image)
            .replace(/\{version\}/g,s.version).replace(/\{latest\}/g,s.latest)
            .replace(/\{bump_type\}/g,s.bump_type).replace(/\{channel\}/g,s.channel);
        } else {
          const tmpl = tmplVal || tmplPlaceholder;
          const sampleList="• *Audiobookshelf*: `2.35.0` → `2.35.1`\n• *Navidrome*: `0.52.0` → `0.53.3`";
          const sampleNames="• Audiobookshelf\n• Navidrome";
          preview=tmpl.replace(/\{count\}/g,"2").replace(/\{list\}/g,sampleList).replace(/\{names\}/g,sampleNames).replace(/\{date\}/g,new Date().toISOString().slice(0,10));
        }
        return (
          <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
            padding:"18px 20px",marginBottom:4}}>
            <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:12}}>
              <span style={{fontSize:13,fontWeight:700,color:C.text}}>Message Template</span>
              <span style={{fontSize:13,color:C.muted,fontWeight:400}}>optional — leave blank for default</span>
              <Tooltip C={C} text={varsTip}>
                <span style={{display:"inline-flex",color:C.muted,cursor:"help",marginLeft:2}}><Icon name="info" size={15}/></span>
              </Tooltip>
            </div>
            <textarea className="fi" rows={5} placeholder={tmplPlaceholder}
              value={tmplVal}
              onChange={e=>setSettings(s=>({...s,[tmplKey]:e.target.value}))}
              style={{fontFamily:"var(--font-mono)",fontSize:12,lineHeight:1.6,resize:"vertical",
                width:"100%",boxSizing:"border-box"}}/>
            <div style={{marginTop:12}}>
              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}>
                <span style={{fontSize:11.5,fontWeight:700,textTransform:"uppercase",
                  letterSpacing:".8px",color:C.muted}}>Live Preview</span>
                <span style={{fontSize:11.5,padding:"1px 8px",borderRadius:999,
                  background:C.hover,color:C.muted,border:`1px solid ${C.border}`,fontWeight:600}}>
                  Sample data
                </span>
              </div>
              <div style={{background:C.input,border:`1px solid ${C.border}`,borderRadius:8,
                padding:"12px 14px",fontSize:13,lineHeight:1.7,whiteSpace:"pre-wrap",color:C.text}}
                dangerouslySetInnerHTML={{__html:renderMd(preview)}}/>
            </div>
          </div>
        );
      })()}
    </>
  );
}
