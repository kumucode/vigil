import React from "react";
import Icon from "../../components/Icon";
import { CSS_TEMPLATE } from "../../services/utils";

// ── AppearanceTab ───────────────────────────────────────────────────────────────
// Appearance tab — custom CSS editor.
// Extracted from dialogs/SettingsDialog.jsx in v3.0. Receives the same props
// object as SettingsDialog (state stays owned by App.jsx and its hooks).
export default function AppearanceTab(props) {
  const {
    C, settings, setSettings,
  } = props;
  return (
    <>
      <p style={{fontSize:12.5,color:C.muted,marginBottom:12,lineHeight:1.6}}>CSS applied live. Use F12 DevTools to inspect class names.</p>
      <div style={{display:"flex",gap:8,marginBottom:12}}>
        <button className="btn btn-g btn-sm" onClick={()=>setSettings(s=>({...s,custom_css:CSS_TEMPLATE}))}><Icon name="copy" size={13}/> Load template</button>
        {settings.custom_css&&<button className="btn btn-d btn-sm" onClick={()=>setSettings(s=>({...s,custom_css:""}))}><Icon name="x" size={13}/> Clear</button>}
      </div>
      <textarea className="css-editor" value={settings.custom_css}
        onChange={e=>setSettings(s=>({...s,custom_css:e.target.value}))}
        placeholder="/* Paste CSS here or click Load template */"/>
    </>
  );
}
