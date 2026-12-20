/**
 * hooks/useTheme.js — theme state for the whole app.
 *
 * Owns: active preset, dark/light mode, accent colour, view mode, branding
 * (app name + logo). Produces the memoised token object `C` and the global
 * stylesheet string `css`.
 *
 * Split in v3.0 — the palette and stylesheet builders moved out:
 *   theme/palettes.js   THEME_PRESETS, buildPalette()  → C
 *   theme/globalCss.js  buildCss(C)                    → css
 *
 * Persistence: localStorage is the instant-paint cache (dt-preset, dt-dark,
 * dt-accent, dt-preset-light, dt-preset-dark, dt-view). The server copy
 * (settings.theme_preset / settings.app_accent) is applied by App.jsx after
 * login via applyServerTheme(), and written back by App.jsx whenever the
 * user changes theme, so the choice follows the user across browsers.
 */
import { useState, useMemo, useCallback } from "react";
import {
  THEME_PRESETS, DEFAULT_PRESET, DEFAULT_DARK_PRESET, DEFAULT_LIGHT_PRESET,
  presetMeta, buildPalette,
} from "../theme/palettes";
import { buildCss } from "../theme/globalCss";

export { THEME_PRESETS };

const ls = {
  get: (k, fallback = "") => { try { return localStorage.getItem(k) ?? fallback; } catch (_) { return fallback; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} },
};

const isHex = v => /^#[0-9a-f]{6}$/i.test(v || "");

function initialTheme() {
  const stored = ls.get("dt-preset");
  const preset = THEME_PRESETS[stored] ? stored : DEFAULT_PRESET;
  const accent = ls.get("dt-accent");
  return { preset, accent: isHex(accent) ? accent : presetMeta(preset).accent };
}

export function useTheme() {
  // preset + accent change together, so they live in one state object.
  // Dark mode is derived from the preset — a preset is either dark or light.
  const [themeState, setThemeState] = useState(initialTheme);
  const [viewMode, setViewMode]     = useState(() => ls.get("dt-view") === "compact" ? "compact" : "grid");
  const [appName, setAppName]       = useState("Vigil");
  const [appLogo, setAppLogo]       = useState("");

  const themePreset = themeState.preset;
  const appAccent   = themeState.accent;
  const darkMode    = presetMeta(themePreset).dark;

  /** Apply a preset (+ optional custom accent) and cache it locally. */
  const changePreset = useCallback((preset, accent) => {
    const key   = THEME_PRESETS[preset] ? preset : DEFAULT_PRESET;
    const meta  = presetMeta(key);
    const next  = { preset: key, accent: isHex(accent) ? accent : meta.accent };
    ls.set("dt-preset", next.preset);
    ls.set("dt-accent", next.accent);
    ls.set("dt-dark", String(meta.dark));
    ls.set(meta.dark ? "dt-preset-dark" : "dt-preset-light", next.preset);
    setThemeState(next);
    return next;
  }, []);

  /** Change only the accent, keeping the current preset. */
  const setAppAccent = useCallback(accent => {
    if (!isHex(accent)) return;
    ls.set("dt-accent", accent);
    setThemeState(s => (s.accent === accent ? s : { ...s, accent }));
  }, []);

  /**
   * Flip between light and dark. Returns to the preset last used in the
   * other mode (falls back to Carbon / Warm Vintage). Returns the new
   * { preset, accent } so the caller can persist it.
   */
  const toggleDark = useCallback(() => {
    const goDark = !presetMeta(themePreset).dark;
    const remembered = ls.get(goDark ? "dt-preset-dark" : "dt-preset-light");
    const fallback   = goDark ? DEFAULT_DARK_PRESET : DEFAULT_LIGHT_PRESET;
    const target     = THEME_PRESETS[remembered] && THEME_PRESETS[remembered].dark === goDark ? remembered : fallback;
    return changePreset(target);
  }, [themePreset, changePreset]);

  /**
   * Apply the theme stored on the server (after login). An empty
   * theme_preset means the server has never stored one (pre-3.0 install):
   * the local choice is kept untouched. Returns true when anything changed.
   */
  const applyServerTheme = useCallback((serverPreset, serverAccent) => {
    if (!THEME_PRESETS[serverPreset]) return false;
    const accent = isHex(serverAccent) ? serverAccent : presetMeta(serverPreset).accent;
    if (serverPreset === themePreset && accent.toLowerCase() === appAccent.toLowerCase()) return false;
    changePreset(serverPreset, accent);
    return true;
  }, [themePreset, appAccent, changePreset]);

  const changeViewMode = useCallback(v => { setViewMode(v); ls.set("dt-view", v); }, []);

  // C and css are pure functions of (preset, accent) — rebuild only when
  // those change, not on every App render.
  const C   = useMemo(() => buildPalette({ dark: darkMode, preset: themePreset, accent: appAccent }),
                      [darkMode, themePreset, appAccent]);
  const css = useMemo(() => buildCss(C), [C]);

  return {
    darkMode, toggleDark,
    viewMode, changeViewMode,
    appName, setAppName,
    appLogo, setAppLogo,
    appAccent, setAppAccent,
    themePreset, changePreset, applyServerTheme,
    C, css,
  };
}
