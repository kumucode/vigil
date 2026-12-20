import React from "react";
import Icon from "../../components/Icon";
import BrandLogo from "../../components/BrandLogo";
import AccentColorPicker from "../../components/AccentColorPicker";
import { THEME_PRESETS } from "../../theme/palettes";

// ── BrandingTab ───────────────────────────────────────────────────────────────
// Branding tab — app name, accent colour, theme preset, logo upload.
// Extracted from dialogs/SettingsDialog.jsx in v3.0. Receives the same props
// object as SettingsDialog (state stays owned by App.jsx and its hooks).
export default function BrandingTab(props) {
  const {
    C, settings, setSettings, logoFileRef, setAppAccent, changePreset, themePreset, appAccent,
  } = props;
  return (
    <>
      {/* ── 2-column layout: left=fields, right=logo preview ── */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(280px,100%),1fr))",gap:20,alignItems:"stretch"}}>
        {/* LEFT: App Name + Accent — flex column so cards share height evenly */}
        <div style={{display:"flex",flexDirection:"column",gap:16}}>
          {/* App Name */}
          <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
            padding:"18px 20px"}}>
            <div style={{fontSize:14,fontWeight:700,color:C.text,marginBottom:10,lineHeight:1.45}}>App Name</div>
            <input className="fi" placeholder="Vigil" value={settings.app_name}
              onChange={e=>setSettings(s=>({...s,app_name:e.target.value}))}
              style={{lineHeight:1.6}}/>
            <p style={{fontSize:13,color:C.muted,marginTop:6,lineHeight:1.6}}>
              Shown in the topbar and browser tab.
            </p>
          </div>

          {/* Accent Color */}
          <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
            padding:"18px 20px"}}>
            <div style={{fontSize:14,fontWeight:700,color:C.text,marginBottom:10,lineHeight:1.45}}>Accent Color</div>
            <div style={{display:"flex",alignItems:"center",gap:14}}>
              <AccentColorPicker value={appAccent} onChange={setAppAccent}/>
              <div>
                <div style={{fontFamily:"var(--font-mono)",fontSize:14,color:C.text,fontWeight:700,letterSpacing:1}}>
                    {appAccent.toUpperCase()}
                  </div>
                <div style={{fontSize:13,color:C.muted,marginTop:3,lineHeight:1.5}}>
                  Click swatch to change
                </div>
              </div>
            </div>
            <p style={{fontSize:13,color:C.muted,marginTop:10,lineHeight:1.6}}>
              Applies to name, card hovers, focus rings, and accent elements — live.
            </p>
          </div>

          {/* Theme Preset — flex:1 so left column matches logo card height */}
          <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
            padding:"18px 20px",flex:1,display:"flex",flexDirection:"column"}}>
            <div style={{fontSize:14,fontWeight:700,color:C.text,marginBottom:6,lineHeight:1.45}}>Theme Preset</div>
            <div style={{fontSize:13,color:C.muted,marginBottom:12,lineHeight:1.55}}>
              Choose a global appearance preset. Accent color can still be overridden above.
            </div>
            <select className="fs" aria-label="Theme preset" value={themePreset}
                onChange={e=>changePreset(e.target.value)}>
                <optgroup label="Light themes">
                  <option value="warm-paper">Warm Vintage — cream &amp; bronze</option>
                  <option value="nordic">Nordic — cool gray &amp; slate</option>
                  <option value="slate">Slate — blue-gray &amp; crisp</option>
                </optgroup>
                <optgroup label="Dark themes">
                  <option value="carbon">Carbon — charcoal &amp; neutral</option>
                  <option value="midnight">Midnight — deep blue &amp; indigo</option>
                </optgroup>
              </select>
            <div style={{marginTop:8,fontSize:13,color:C.muted,lineHeight:1.6,padding:"8px 12px",background:C.card,borderRadius:8,border:`1px solid ${C.border}`}}>
              {THEME_PRESETS[themePreset]?.desc}
            </div>
          </div>

        </div>

        {/* RIGHT: Logo upload area */}
        <div style={{minWidth:220,display:"flex",flexDirection:"column"}}>
          <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
            padding:"18px",flex:1,display:"flex",flexDirection:"column",alignItems:"stretch"}}>
            <div style={{fontSize:14,fontWeight:700,color:C.text,marginBottom:12,lineHeight:1.45}}>Logo</div>

            {/* Preview area — vertically centered in remaining card space */}
            <div style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:12}}>
            {/* Preview square */}
            <div style={{
              width:"100%",maxWidth:220,aspectRatio:"1",borderRadius:12,
              border:`2px dashed ${C.border}`,
              display:"flex",alignItems:"center",justifyContent:"center",
              background:C.surface,position:"relative",
              overflow:"hidden",cursor:"pointer",transition:"border-color .15s"}}
              onClick={()=>logoFileRef.current?.click()}
              onDragOver={e=>{e.preventDefault();e.currentTarget.style.borderColor=C.accent;}}
              onDragLeave={e=>{e.currentTarget.style.borderColor=C.border;}}
              onDrop={e=>{
                e.preventDefault(); e.currentTarget.style.borderColor=C.border;
                const f=e.dataTransfer.files?.[0];
                if(!f||!f.type.startsWith("image/")) return;
                const r=new FileReader();
                r.onload=ev=>setSettings(s=>({...s,app_logo:ev.target.result}));
                r.readAsDataURL(f);
              }}
              onMouseEnter={e=>e.currentTarget.style.borderColor=C.accent}
              onMouseLeave={e=>e.currentTarget.style.borderColor=C.border}>
              {settings.app_logo
                ? <img src={settings.app_logo}
                    style={{maxWidth:"calc(100% - 32px)",maxHeight:"calc(100% - 32px)",objectFit:"contain",display:"block",margin:"auto"}}
                    alt="App logo"/>
                : <div style={{textAlign:"center",color:C.muted}}>
                    <div style={{display:"flex",justifyContent:"center",marginBottom:8}}>
                      <BrandLogo height={56}/>
                    </div>
                    <div style={{fontSize:12,lineHeight:1.5}}>Click to upload<br/>or drag & drop</div>
                  </div>
              }
            </div>

            {/* Upload / Remove buttons */}
            <div style={{display:"flex",flexDirection:"column",gap:6,width:"100%",maxWidth:220}}>
              <button className="btn btn-primary btn-sm"
                onClick={()=>logoFileRef.current?.click()}>
                <Icon name="camera" size={12}/> Upload Logo
              </button>
              {settings.app_logo && (
                <button className="btn btn-danger btn-sm"
                  onClick={()=>setSettings(s=>({...s,app_logo:""}))}>
                  <Icon name="x" size={12}/> Use built-in logo
                </button>
              )}
            </div>

            <p style={{fontSize:11.5,color:C.muted,marginTop:8,lineHeight:1.5,textAlign:"center"}}>
              PNG · SVG · WebP · Max 512 KB
            </p>
            </div>{/* end centered flex wrapper */}
          </div>
        </div>
      </div>
    </>
  );
}
