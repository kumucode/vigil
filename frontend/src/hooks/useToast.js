import { useState, useRef, useCallback, useEffect } from "react";

/**
 * useToast — one transient notification at a time.
 *
 * Extracted from App.jsx in v3.0. The previous inline version started a new
 * setTimeout per toast without cancelling the old one, so a stale timer
 * from an earlier toast could dismiss a newer one early.
 *
 *   const { notif, toast } = useToast();
 *   toast("Saved!");                       // success, 3.5 s
 *   toast("Failed", "error");              // "success" | "error" | "info"
 *   toast("Update started", "info", 4000); // custom duration (ms)
 */
export function useToast() {
  const [notif, setNotif] = useState(null);   // { msg, type } | null
  const timer = useRef(null);

  const toast = useCallback((msg, type = "success", ms = 3500) => {
    clearTimeout(timer.current);
    setNotif({ msg, type });
    timer.current = setTimeout(() => setNotif(null), ms);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { notif, toast };
}
