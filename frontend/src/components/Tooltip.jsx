import { useState, useRef } from "react";
import { createPortal } from "react-dom";

/**
 * Tooltip — hover / focus hint rendered through a portal (never clipped by a
 * scrolling dialog). `C` (theme tokens) is required so it follows the theme.
 */
export default function Tooltip({ text, children, C, delay = 450 }) {
  const [visible, setVisible] = useState(false);
  const [pos, setPos] = useState({top:0, left:0});
  const timerRef = useRef(null);
  const anchorRef = useRef(null);

  const show = () => {
    if (anchorRef.current) {
      const r = anchorRef.current.getBoundingClientRect();
      setPos({ top: r.top + window.scrollY, left: r.left + r.width / 2 + window.scrollX });
    }
    setVisible(true);
  };

  return (
    <div ref={anchorRef} style={{position:"relative",display:"inline-flex"}}
      onMouseEnter={()=>{ timerRef.current = setTimeout(show, delay); }}
      onMouseLeave={()=>{ clearTimeout(timerRef.current); setVisible(false); }}
      onFocus={show}
      onBlur={()=>{ clearTimeout(timerRef.current); setVisible(false); }}>
      {children}
      {visible && createPortal(
        <div style={{
          position:"absolute", top: pos.top - 8, left: pos.left,
          transform:"translate(-50%, -100%)",
          background:C.surface, border:`1px solid ${C.border}`, borderRadius:8,
          padding:"9px 14px", fontSize:12.5, color:C.text, lineHeight:1.6,
          whiteSpace:"normal", width:"max-content", maxWidth:"min(400px, calc(100vw - 24px))", zIndex:99999,
          boxShadow:"0 4px 18px rgba(0,0,0,.35)", pointerEvents:"none", textAlign:"left",
        }}>
          {text}
          <div style={{position:"absolute",top:"100%",left:"50%",transform:"translateX(-50%)",
            width:0,height:0,borderLeft:"6px solid transparent",borderRight:"6px solid transparent",
            borderTop:`6px solid ${C.border}`}}/>
        </div>,
        document.body
      )}
    </div>
  );
}
