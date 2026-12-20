import { useState, useRef, useCallback } from "react";
import { fetchIconLibraries } from "../services/api";

const SOURCES = {
  dashboard: { cdn: "https://cdn.jsdelivr.net/gh/walkxcode/dashboard-icons/png", label: "Dashboard Icons" },
  selfhst:   { cdn: "https://cdn.jsdelivr.net/gh/selfhst/icons/png",             label: "selfh.st" },
};

/**
 * useIconSearch — icon library search for the Customise dialog.
 *
 * Extracted from App.jsx in v3.0. The two public icon indexes (dashboard-icons
 * and selfh.st, via jsDelivr) are fetched once on first use and cached in a
 * ref. Search is a local, ranked name match — no network call per keystroke.
 *
 *   status: "idle" | "loading" | "ready" | "offline"
 */
export function useIconSearch() {
  const [query, setQuery]     = useState("");
  const [results, setResults] = useState([]);       // [{ name, url, source }]
  const [status, setStatus]   = useState("idle");
  const libRef   = useRef(null);                     // full merged list
  const queryRef = useRef("");

  const rank = useCallback(q => {
    const needle = q.toLowerCase().replace(/[-_.\s]/g, "");
    if (!needle || !libRef.current) return [];
    return libRef.current
      .map(icon => {
        const n = icon.name.toLowerCase().replace(/[-_.]/g, "");
        if (n === needle)          return { ...icon, score: 3 };
        if (n.startsWith(needle))  return { ...icon, score: 2 };
        if (n.includes(needle))    return { ...icon, score: 1 };
        return null;
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .slice(0, 60);
  }, []);

  /** Fetch the icon indexes in the background (no-op once loaded). */
  const loadLibrary = useCallback(async () => {
    if (libRef.current || status === "loading") return;
    setStatus("loading");
    const list = [];
    try {
      const libs = await fetchIconLibraries();
      for (const [key, src] of Object.entries(SOURCES)) {
        for (const f of (libs[key]?.files || [])) {
          const name = typeof f === "string" ? f : f?.name;
          const m = (name || "").match(/\/png\/([^/]+)\.png$/i);
          if (m) list.push({ name: m[1], url: `${src.cdn}/${m[1]}.png`, source: src.label });
        }
      }
    } catch (_) {}
    libRef.current = list;
    setStatus(list.length ? "ready" : "offline");
    if (queryRef.current.trim()) setResults(rank(queryRef.current));
  }, [status, rank]);

  const search = useCallback(q => {
    queryRef.current = q;
    setQuery(q);
    setResults(q.trim() ? rank(q) : []);
  }, [rank]);

  const reset = useCallback(() => { queryRef.current = ""; setQuery(""); setResults([]); }, []);

  return { query, results, status, loadLibrary, search, reset };
}
