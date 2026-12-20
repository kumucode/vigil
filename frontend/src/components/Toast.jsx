import React from "react";
import Icon from "./Icon";

/** Toast — transient notification (state lives in hooks/useToast.js). */
export default function Toast({ notif, C }) {
  if (!notif) return null;
  const color = notif.type === "error" ? C.toastErr : notif.type === "info" ? C.toastInfo : C.toastOk;
  const icon  = notif.type === "error" ? "x"      : notif.type === "info" ? "info"   : "check";
  return (
    <div className="toast" role={notif.type === "error" ? "alert" : "status"} aria-live="polite">
      <span className="toast-ico" style={{ color }}><Icon name={icon} size={15} strokeWidth={2.6}/></span>
      <span style={{ minWidth: 0 }}>{notif.msg}</span>
    </div>
  );
}
