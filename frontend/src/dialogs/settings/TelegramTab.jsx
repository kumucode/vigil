import React from "react";
import Icon from "../../components/Icon";

// ── TelegramTab ───────────────────────────────────────────────────────────────
// Telegram tab (settingsTab==="integrations") — bot token, chat ID, webhook, last delivery status.
// Extracted from dialogs/SettingsDialog.jsx in v3.0. Receives the same props
// object as SettingsDialog (state stays owned by App.jsx and its hooks).
export default function TelegramTab(props) {
  const {
    C, settings, setSettings, showChatId, setShowChatId, tgTesting, tgTestMsg, telegramSet,
    clearTelegram,
  } = props;
  return (
    <>
      {/* ── Header card with security note ── */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
        padding:"18px 20px",marginBottom:20}}>
        <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:12}}>
          <div style={{width:32,height:32,borderRadius:8,background:C.success+"1c",
            display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
            <Icon name="lock" size={15} color={C.iconSecondary}/>
          </div>
          <div>
            <div style={{fontSize:14,fontWeight:700,color:C.text,lineHeight:1.45}}>Telegram Notifications</div>
            <div style={{fontSize:13,color:C.muted,marginTop:1,lineHeight:1.5}}>
              Bot token is encrypted at rest and never returned to the browser.
            </div>
          </div>
        </div>
        {/* Status row */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",
          padding:"10px 12px",borderRadius:8,background:C.surface,
          border:`1px solid ${C.border}`}}>
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <span style={{width:7,height:7,borderRadius:"50%",
              background:telegramSet?C.success:C.muted,flexShrink:0}}/>
            <span style={{fontSize:13,color:telegramSet?C.success:C.muted,fontWeight:600}}>
              {telegramSet?"Telegram configured":"Not configured"}
            </span>
          </div>
          {telegramSet && (
            <button className="btn btn-danger btn-sm"
              onClick={clearTelegram}>
              Remove Configuration
            </button>
          )}
        </div>
      </div>

      {/* ── Token input ── */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
        padding:"18px 20px",marginBottom:20}}>
        <div style={{fontSize:14,fontWeight:700,color:C.text,marginBottom:14,lineHeight:1.45}}>
          {telegramSet?"Replace Bot Token":"Bot Token"}
        </div>
        <input className="fi" type="password"
          placeholder={telegramSet?"Paste new token to replace…":"123456789:AABBCCDDEEFFaabbccddeeff"}
          value={settings.telegram_token||""}
          onChange={e=>setSettings(s=>({...s,telegram_token:e.target.value}))}
          style={{lineHeight:1.6}}/>
        <p style={{fontSize:13,color:C.muted,marginTop:6,lineHeight:1.6}}>
          Create a bot via <strong>@BotFather</strong> on Telegram, then paste the token here.
        </p>

        <div style={{fontSize:13,fontWeight:700,color:C.text,marginTop:16,marginBottom:10,lineHeight:1.5}}>Chat ID</div>
        <div style={{position:"relative",display:"flex",alignItems:"center"}}>
          <input className="fi" type={showChatId?"text":"password"}
            placeholder="Your Telegram user or group ID"
            value={settings.telegram_chat_id}
            onChange={e=>setSettings(s=>({...s,telegram_chat_id:e.target.value}))}
            style={{paddingRight:40,lineHeight:1.6}}/>
          <button title={showChatId?"Hide Chat ID":"Show Chat ID"}
            onClick={()=>setShowChatId(v=>!v)}
            style={{position:"absolute",right:10,background:"none",border:"none",
              cursor:"pointer",color:C.muted,padding:4,display:"flex",alignItems:"center"}}>
            {showChatId
              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            }
          </button>
        </div>
        <p style={{fontSize:13,color:C.muted,marginTop:6,lineHeight:1.6}}>
          Message <strong>@userinfobot</strong> to find your Chat ID. Click the eye to reveal.
        </p>
      </div>

      {/* ── Webhook ── */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
        padding:"18px 20px",marginBottom:16}}>
        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
          <span style={{fontSize:13,fontWeight:700,color:C.text}}>Webhook URL</span>
          <span style={{fontSize:13,color:C.muted,fontWeight:400}}>optional</span>
        </div>
        <input className="fi"
          placeholder="https://ntfy.sh/topic  or  https://discord.com/api/webhooks/…"
          value={settings.webhook_url}
          onChange={e=>setSettings(s=>({...s,webhook_url:e.target.value}))}
          style={{lineHeight:1.6}}/>
        <p style={{fontSize:13,color:C.muted,marginTop:6,lineHeight:1.6}}>
          Compatible with ntfy, Gotify, Discord, Slack, or any HTTP JSON endpoint.
        </p>
      </div>

      {/* ── Test result ── */}
      {tgTestMsg && (
        <div style={{fontSize:12,padding:"10px 14px",borderRadius:8,marginBottom:8,fontWeight:600,
          lineHeight:1.5,
          background: tgTesting==="ok" ? C.success+"1a" : tgTesting==="error" ? C.danger+"18" : C.surface,
          color:       tgTesting==="ok" ? C.success  : tgTesting==="error" ? C.danger  : C.muted,
          border:`1px solid ${tgTesting==="ok"?C.success+"44":tgTesting==="error"?C.danger+"33":C.border}`}}>
          {tgTesting==="ok" ? "Test sent successfully. Check your Telegram." :
           tgTesting==="error" ? `Connection failed: ${tgTestMsg}` :
           "Sending test…"}
        </div>
      )}

      {/* ── Last real delivery (not a test) ── */}
      {settings.delivery_status && Object.keys(settings.delivery_status).length > 0 && (
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
          padding:"16px 20px",marginTop:4}}>
          <div style={{fontSize:14,fontWeight:700,color:C.text,marginBottom:4,lineHeight:1.6}}>
            Last notification delivery
          </div>
          <p style={{margin:"0 0 12px",fontSize:12.5,color:C.muted,lineHeight:1.6}}>
            Outcome of the most recent real notification, not a test.
          </p>
          {Object.entries(settings.delivery_status).map(([channel, st]) => (
            <div key={channel} style={{display:"flex",alignItems:"flex-start",gap:10,
              padding:"8px 0",borderTop:`1px solid ${C.border}`}}>
              <span style={{width:8,height:8,borderRadius:"50%",flexShrink:0,marginTop:6,
                background: st.ok ? C.success : C.danger}}/>
              <div style={{minWidth:0,flex:1}}>
                <div style={{fontSize:13,fontWeight:600,color:C.text,
                  textTransform:"capitalize",lineHeight:1.6}}>
                  {channel} — {st.ok ? "delivered" : "failed"}
                </div>
                {st.error && (
                  <div style={{fontSize:12,color:C.danger,lineHeight:1.6,
                    wordBreak:"break-word",paddingBottom:".1em"}}>{st.error}</div>
                )}
                {st.at && (
                  <div style={{fontSize:11.5,color:C.muted,lineHeight:1.6}}>
                    {String(st.at).replace("T"," ").replace("+00:00"," UTC")}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
