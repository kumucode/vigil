import React from "react";
import { copyText } from "../../services/utils";

// ── AgentsTab ───────────────────────────────────────────────────────────────
// Agents tab — remote agent hosts list, connection test, launches the HostWizard.
// Extracted from dialogs/SettingsDialog.jsx in v3.0. Receives the same props
// object as SettingsDialog (state stays owned by App.jsx and its hooks).
export default function AgentsTab(props) {
  const {
    C, api, toast, hosts, setHosts, caReady, setHostTesting, hostTestMsg, setHostTestMsg,
    setActiveHost, setHostForm, setHostWizardStep, setNewToken, setHostModal, setInstallToken,
    setDecKey, setTokenExpiry, setIsPublicIp,
  } = props;
  return (
    <>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:12}}>
        <div>
          <div style={{fontWeight:700,fontSize:18,lineHeight:1.5,color:C.text}}>Remote agents</div>
          <div style={{fontSize:14,color:C.muted,marginTop:6,lineHeight:1.6}}>Connect Vigil to hosts where your containers run — no SSH required. New agents use mutual TLS automatically.</div>
        </div>
        <button className="btn-add-app btn-sm"
        style={{fontSize:12,padding:"5px 14px",height:36,borderRadius:9}}
        onClick={()=>{
          setHostForm({name:"",ip:"",port:"7777",allowed_base:"/home"});
          setHostWizardStep(1); setNewToken(""); setHostModal("add");
        }}>+ Add host</button>
      </div>
      {caReady===false && (
        <div style={{background:C.danger+"14",border:`0.5px solid ${C.danger}44`,borderRadius:8,
          padding:"9px 12px",marginBottom:12,display:"flex",gap:8,alignItems:"center"}}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={C.danger} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          <div style={{fontSize:12,color:C.danger,lineHeight:1.6}}>
            <strong>CA not ready</strong> — TLS provisioning is unavailable. Check that the
            <code> cryptography</code> package is installed and the data volume is writable.
            Check backend logs for details.
          </div>
        </div>
      )}

      {hosts.length===0 && (
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
          padding:20,textAlign:"center"}}>
          <div style={{fontSize:13,color:C.text,marginBottom:4,lineHeight:1.5}}>No hosts configured yet.</div>
          <div style={{fontSize:13,color:C.muted,lineHeight:1.55}}>Add your first remote host to monitor containers without SSH.</div>
        </div>
      )}

      {hosts.map(host=>(
        <div key={host.id} style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:"24px 28px",marginBottom:16}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <div style={{width:32,height:32,borderRadius:7,background:C.accent+"22",display:"flex",alignItems:"center",justifyContent:"center"}}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="8" width="18" height="12" rx="2"/>
                  <circle cx="8.5" cy="13.5" r="1.5"/>
                  <circle cx="15.5" cy="13.5" r="1.5"/>
                  <path d="M9 17h6"/>
                  <path d="M12 8V4"/>
                  <circle cx="12" cy="3" r="1"/>
                </svg>
              </div>
              <div>
                <div style={{display:"flex",alignItems:"center",gap:7}}>
                  <span style={{fontWeight:700,fontSize:16,lineHeight:1.5}}>{host.name}</span>
                  <span style={{fontSize:11.5,padding:"2px 7px",borderRadius:20,fontWeight:600,
                    background:host.status==="connected"?C.success+"22":host.status==="unreachable"?C.danger+"22":C.muted+"22",
                    color:host.status==="connected"?C.success:host.status==="unreachable"?C.danger:C.muted}}>
                    {host.status==="connected"?"● Connected":host.status==="unreachable"?"● Unreachable":"● Unknown"}
                  </span>
                  {host.tls_enabled
                    ? <span style={{fontSize:11.5,padding:"2px 7px",borderRadius:20,fontWeight:600,
                        background:C.info+"22",color:C.info}}>
                        TLS
                      </span>
                    : <span title="Upgrade this host to use mutual TLS"
                        style={{fontSize:11.5,padding:"2px 7px",borderRadius:20,fontWeight:600,
                        background:C.warning+"22",color:C.warning,cursor:"pointer"}}
                        onClick={async()=>{
                          setActiveHost(host);
                          setHostForm({name:host.name,ip:host.ip,port:String(host.port),allowed_base:host.allowed_base});
                          setNewToken("");
                          try {
                            const t = await api(`/hosts/${host.id}/generate-install-token`,{method:"POST"});
                            setInstallToken(t.install_token);
                            setDecKey(t.dec_key);
                            setTokenExpiry(t.expires_at);
                            setIsPublicIp(t.public_ip||false);
                          } catch(e){ toast("Could not generate install tokens: "+e.message,"error"); return; }
                          setHostWizardStep(2);
                          setHostModal("add");
                        }}>
                        Upgrade to TLS
                      </span>
                  }
                </div>
                <div style={{fontSize:13,color:C.muted,marginTop:4,lineHeight:1.6}}>{host.ip}:{host.port} · path: {host.allowed_base} · {host.app_count||0} app{host.app_count!==1?"s":""}</div>
              </div>
            </div>
            <div style={{display:"flex",gap:6,alignItems:"center"}}>
              <button className="btn btn-test btn-sm"
                title="Test connection to this agent"
                onClick={async()=>{
                  setHostTesting(true); setHostTestMsg("Testing…");
                  let linger = 4000;
                  try {
                    const r = await api(`/hosts/${host.id}/test`,{method:"POST"});
                    setHostTestMsg("Connected!"); setHosts(h=>h.map(hh=>hh.id===host.id?{...hh,status:"connected"}:hh));
                    // Connected is not the same as healthy: say so when Docker is unusable or the agent is old.
                    if (r?.agent?.docker_ok === false) { toast(`Connected, but Docker is not usable by the agent: ${r.agent.docker_problem||"unknown problem"}\n\nRun on the host: sudo vigil-setup --status`, "error"); linger = 8000; }
                    else if (r?.agent_outdated) { toast(r.warning, "info"); linger = 8000; }
                  } catch(e) {
                    setHostTestMsg("Unreachable"); setHosts(h=>h.map(hh=>hh.id===host.id?{...hh,status:"unreachable"}:hh));
                    toast(e.message || "The agent could not be reached.", "error");   // the reason used to be dropped
                  }
                  setHostTesting(false); setTimeout(()=>setHostTestMsg(""),linger);
                }}>Test</button>
              <button className="btn btn-secondary btn-sm"
                title="Edit host name, IP or path"
                onClick={()=>{
                  setActiveHost(host);
                  setHostForm({name:host.name,ip:host.ip,port:String(host.port),allowed_base:host.allowed_base});
                  setHostModal("edit");
                }}>Edit</button>
              <button className="btn btn-danger btn-sm"
                title="Remove this host from Vigil"
                onClick={async()=>{
                  if(!confirm(`Remove host "${host.name}"? Apps linked to it will be unlinked.`)) return;
                  await api(`/hosts/${host.id}`,{method:"DELETE"});
                  setHosts(h=>h.filter(hh=>hh.id!==host.id));
                  toast("Host removed.");
                }}>Remove</button>
            </div>
          </div>
          <div style={{marginTop:10,paddingTop:10,borderTop:`1px solid ${C.border}`}}>
            <div style={{fontSize:13,color:C.muted,fontWeight:700,textTransform:"uppercase",letterSpacing:".6px",marginBottom:12}}>Agent Token</div>
            <div style={{display:"flex",alignItems:"center",gap:8,background:C.input,borderRadius:8,padding:"8px 12px",border:`1px solid ${C.border}`,marginBottom:4}}>
              <span style={{fontFamily:"var(--font-mono)",fontSize:13,color:C.muted,flex:1,letterSpacing:".05em"}}>vigil-••••••••••••</span>
              <span style={{fontSize:11.5,color:C.muted,fontStyle:"italic"}}>hidden for security</span>
            </div>
            <div style={{display:"flex",gap:6,marginBottom:14}}>
              {(()=>{
                return (
                  <button className="btn btn-primary btn-sm"
                    title="Creates a new registration token. You must update the agent on the remote host."
                    onClick={async()=>{
                      if(!confirm("Regenerate agent token? You must update the vigil-agent config on that host.")) return;
                      const r = await api(`/hosts/${host.id}/regenerate-token`,{method:"POST"});
                      setNewToken(r.token); setActiveHost(host); setHostModal("token");
                    }}>Regenerate Agent Token</button>
                );
              })()}
            </div>
            <div style={{fontSize:13,color:C.muted,marginBottom:5,lineHeight:1.5,fontWeight:600}}>Remove agent</div>
            <div style={{fontSize:13,color:C.muted,lineHeight:1.6,marginBottom:6}}>
              Run on <strong style={{color:C.text}}>{host.name}</strong> ({host.ip}):
            </div>
            <div style={{display:"flex",alignItems:"flex-start",gap:8}}>
              <code style={{fontFamily:"var(--font-mono)",fontSize:11.5,display:"block",
                background:C.input,borderRadius:6,padding:"7px 10px",flex:1,
                border:`1px solid ${C.border}`,color:C.text,lineHeight:1.6,wordBreak:"break-all"}}>
                curl -s {window.location.origin}/agent/uninstall.sh | bash
              </code>
              <button className="btn btn-secondary btn-sm" style={{flexShrink:0}}
                onClick={()=>{ copyText(`curl -s ${window.location.origin}/agent/uninstall.sh | bash`); toast("Copied"); }}>
                Copy
              </button>
            </div>
            <div style={{fontSize:11.5,color:C.muted,marginTop:6,lineHeight:1.5}}>
              Then click <strong>Remove</strong> above to remove this host from Vigil.
            </div>
          </div>
        </div>
      ))}
      {hostTestMsg && <div style={{fontSize:12,color:hostTestMsg==="Connected!"?C.success:C.danger,marginTop:4,textAlign:"center"}}>{hostTestMsg}</div>}
    </>
  );
}
