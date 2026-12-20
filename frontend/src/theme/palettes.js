/**
 * theme/palettes.js — Vigil design tokens (the `C` object).
 *
 * Split out of hooks/useTheme.js in v3.0. This file owns every colour in the
 * app: surfaces, text, buttons, status colours and the semantic tokens
 * (danger / success / warning / caution / info). Components must read colours
 * from `C` — never hardcode a hex value in a component.
 *
 *   hooks/useTheme.js   state (preset, dark mode, accent) + memoised C / css
 *   theme/palettes.js   this file — buildPalette() → C
 *   theme/globalCss.js  buildCss(C) → the global stylesheet string
 */
import { _hexToRgba, _contrastOn, _lighten, _darken, ensureContrast } from "../services/utils";

// ── Preset registry ───────────────────────────────────────────────────────────
export const THEME_PRESETS = {
  "warm-paper": { dark: false, accent: "#964B07", label: "Warm Vintage",  desc: "Warm cream base with bronze accent. Ideal for daily use." },
  "nordic":     { dark: false, accent: "#4C566A", label: "Nordic",        desc: "Clean cool-gray palette with slate accent." },
  "slate":      { dark: false, accent: "#3B78B5", label: "Slate",         desc: "Fresh slate-blue light theme. Crisp and professional." },
  "carbon":     { dark: true,  accent: "#A0A0A0", label: "Carbon",        desc: "Dark charcoal system. Switches to dark mode automatically." },
  "midnight":   { dark: true,  accent: "#7C6FCD", label: "Midnight",      desc: "Deep blue-black with indigo accent. Rich and immersive." },
};

export const DEFAULT_PRESET       = "warm-paper";
export const DEFAULT_DARK_PRESET  = "carbon";
export const DEFAULT_LIGHT_PRESET = "warm-paper";

/** Resolve a preset key to its metadata, falling back to the default preset. */
export const presetMeta = key => THEME_PRESETS[key] || THEME_PRESETS[DEFAULT_PRESET];

const isHex = v => /^#[0-9a-f]{6}$/i.test(v || "");

// ── DARK PALETTE ──────────────────────────────────────────────────────────────
function buildDark(preset, _accent) {
  const isMid    = preset === "midnight";
  const _bg      = isMid ? "#050812" : "#08080f";
  const _surface = isMid ? "#0C1120" : "#10101c";
  const _card    = isMid ? "#111828" : "#181826";
  const _border  = isMid ? "#1A2438" : "#252538";
  const _text    = isMid ? "#CDD8EC" : "#eeeef8";
  const _muted   = isMid ? "#7890B4" : "#9090b8";
  const _hover   = isMid ? "#182240" : "#1e1e30";
  const _alt     = isMid ? "#0E1828" : "#10101c";
  const _input   = isMid ? "#0A1020" : "#0e0e1a";
  const _header  = isMid ? "#03060E" : "#060610";
  // Readable text/icon variant of the (free-form) accent
  const _accentText = ensureContrast(_accent, _card, 4.5);

  // ── BUTTON SYSTEM (dark) ────────────────────────────────────────────────
  // Primary keeps the translucent accent treatment in dark themes (reads
  // well on near-black surfaces); explicit hover/active states.
  const _pBg     = _hexToRgba(_accent, 0.16);
  const _pTxt    = ensureContrast(_lighten(_accent, 0.25), _card, 4.5);
  const _pBorder = _hexToRgba(_accent, 0.40);
  const _pHover  = _hexToRgba(_accent, 0.26);
  const _pActive = _hexToRgba(_accent, 0.34);
  // Danger / remove
  const _dnBg     = "rgba(170,74,68,.20)";
  const _dnTxt    = "#E8B6B2";
  const _dnBorder = "#AA4A44";
  const _dnHover  = "rgba(170,74,68,.32)";
  // Close
  const _clBg     = _hexToRgba(_muted, 0.18);
  const _clTxt    = isMid ? "#A9B9D4" : "#b4b4d0";
  const _clBorder = _hexToRgba(_muted, 0.45);
  // Test
  const _tsBg     = _hexToRgba("#185FA5", 0.22);
  const _tsTxt    = "#7FB0E0";
  const _tsBorder = "#185FA5";
  const _tsHover  = _hexToRgba("#185FA5", 0.34);

  return {
    dark: true,
    bg:_bg, surface:_surface, card:_card, border:_border,
    text:_text, muted:_muted, accent:_accent, accentText:_accentText, header:_header,
    glow:_hexToRgba(_accent, 0.22),
    hover:_hover, alt:_alt, input:_input,
    onAccent: _contrastOn(_accent),
    shadow:"rgba(0,0,0,.35)", btnBW:"1px",
    // Semantic tokens — always 6-digit hex so an alpha suffix can be appended
    danger:"#e05c5c", success:"#22C55E", warning:"#e0c43c", caution:"#e08c3c", info:"#7FB0E0",
    toggleOff:"#3a3a5c", codeBg:_input, codeText:_text,
    // Buttons — primary
    btnPrimBg:_pBg, btnPrimText:_pTxt, btnPrimBorder:_pBorder,
    btnPrimHoverBg:_pHover, btnPrimActiveBg:_pActive,
    btnSecBg:_card, btnSecText:_muted,
    // Buttons — danger / remove
    btnDangerBg:_dnBg, btnDangerText:_dnTxt, btnDangerBorder:_dnBorder, btnDangerHoverBg:_dnHover,
    // Buttons — close
    btnCloseBg:_clBg, btnCloseText:_clTxt, btnCloseBorder:_clBorder, btnCloseOpacity:"1", btnCloseHoverBg:"#3D4758", btnCloseHoverText:"#ffffff",
    // Buttons — test
    btnTestBg:_tsBg, btnTestText:_tsTxt, btnTestBorder:_tsBorder, btnTestHoverBg:_tsHover, btnTestHoverText:_tsTxt,
    btnSuccessBg:"rgba(47,107,79,0.25)", btnSuccessText:"#6dba8a", btnSuccessBorder:"rgba(109,186,138,0.35)", btnSuccessHoverBg:"rgba(47,107,79,0.42)",
    btnGhost:_card,
    checkBg:"transparent", checkBorder:_border, checkText:_text,
    scBorder:_border, toastBg:_card, toastBorder:_border, toastText:_text,
    toastOk:"#22C55E", toastErr:"#e05c5c", toastInfo:_accentText,
    rowOdd:_surface, rowEven:_alt, rowHover:_hover,
    navOn:_hexToRgba(_accent, 0.11), navOnText:_accentText,
    // Icon colours — accent-derived, never gray
    iconAction:_hexToRgba(_accentText, 0.78), iconSubtle:_hexToRgba(_accentText, 0.45),
    iconPrimary:_text, iconSecondary:_hexToRgba(_text, 0.82),
    // Add App button
    addBg:"rgba(56,190,118,.09)", addBorder:"rgba(56,190,118,.64)", addHoverBg:"rgba(56,190,118,.15)", addText:"#F7F3EE",
    // Green glow — suppressed in dark (status colours handle their own glow)
    successGlow:"",
    // Status map — single source of truth across ALL views.
    statusMap:{
      "up-to-date":{ fg:"#22C55E",  bg:"rgba(34,197,94,.10)",    border:"rgba(34,197,94,.22)"   },
      "outdated":  { fg:"#e05c5c",  bg:"rgba(224,92,92,.08)",    border:"rgba(224,92,92,.25)"   },
      "pinned":    { fg:"#9a9ac0",  bg:"#6b6b8a18",              border:"#6b6b8a40"             },
      "unknown":   { fg:"#a78bfa",  bg:"#a78bfa14",              border:"#a78bfa33"             },
      "error":     { fg:"#e08c3c",  bg:"rgba(224,140,60,.08)",   border:"rgba(224,140,60,.25)"  },
    },
  };
}

// ── LIGHT PALETTE ─────────────────────────────────────────────────────────────
function buildLight(preset, _accent) {
  const isNordic = preset === "nordic";
  const isSlate  = preset === "slate";
  const isWarm   = !isNordic && !isSlate;

  // Surface grid
  const _bg      = isNordic ? "#ECEFF4" : isSlate ? "#F0F4F8" : "#F3EEE8";
  const _surface = isNordic ? "#E5E9F0" : isSlate ? "#E6EBF2" : "#ECE4DC";
  const _card    = isNordic ? "#D8DEE9" : isSlate ? "#DAE1EB" : "#E5DDD5";
  const _border  = isNordic ? "#A8B3C0" : isSlate ? "#BEC9D6" : "#B8A99C";
  const _text    = isNordic ? "#1E2330" : isSlate ? "#1A2535" : "#362C23";
  const _muted   = isNordic ? "#3D4758" : isSlate ? "#465564" : "#5E5349";
  const _hover   = isNordic ? "#D0D9E4" : isSlate ? "#D0DAE6" : "#DDD2C7";
  const _alt     = isNordic ? "#E0E5EE" : isSlate ? "#DDE3EC" : "#E9E2DA";
  const _input   = isNordic ? "#D8DEE9" : isSlate ? "#DAE1EB" : "#E8E1D9";
  const _header  = isNordic ? "#CDD3DF" : isSlate ? "#CDD6E2" : "#DDD5CC";
  const _rowOdd  = _surface;
  const _rowEven = isNordic ? "#ECEFF4" : isSlate ? "#F0F4F8" : "#F1EBE5";
  const _rowHov  = _hover;
  // Readable text/icon variant of the (free-form) accent, measured against
  // the darkest surface text is drawn on.
  const _accentText = ensureContrast(_accent, _card, 4.5);

  // Danger — badge background/border keep each preset's own hue; the TEXT
  // tone is darkened so it reaches 4.5:1 on that preset's card surface
  // (v2.7 values #B54F4A / #BF616A / #B85060 measured 3.0–3.7:1).
  const _dBg  = isNordic ? "#FBECEC" : isSlate ? "#FAECED" : "#F2DDD8";
  const _dTx  = isNordic ? "#A33F4F" : isSlate ? "#A33F4F" : "#9F3A36";
  const _dBd  = isNordic ? "#F0C4C7" : isSlate ? "#EDB8C2" : "#E0B0AA";

  // Success — same hue family as the canonical #22C55E, darkened for text
  // on light surfaces (#1E9E54 measured 2.6:1 on the card surface).
  const _okFg = "#166534";
  const _okBg = "rgba(34,197,94,.12)";
  const _okBd = "rgba(34,197,94,.42)";

  // ── BUTTON SYSTEM (light) ───────────────────────────────────────────────
  // Same hues and treatment as v2.7 (translucent fill + solid border in
  // Warm Vintage, solid fills elsewhere). Fill opacities were raised to the
  // lowest value at which the label reaches WCAG AA (4.5:1) on the surface —
  // the v2.7 values measured 2.3–3.4:1. See CHANGELOG [3.0] for the table.
  const _onFill      = isWarm ? "#FBF3E8" : "#ffffff";   // label colour on filled buttons
  const _slatePurple = "#7C6FA8";

  // ── PRIMARY / SAVE ──────────────────────────────────────────────────────
  const _pBg     = isWarm ? "rgba(150,75,7,0.88)"       : isNordic ? "#3D4758"                : "#34699E";
  const _pTxt    = _onFill;
  const _pBorder = isWarm ? "#964B07"                   : isNordic ? "#3D4758"                : "#2F5F90";
  const _pHover  = isWarm ? "rgba(150,75,7,0.96)"       : isNordic ? _lighten("#3D4758",0.15) : "#2F5F90";
  const _pActive = isWarm ? "rgba(150,75,7,1.0)"        : isNordic ? _lighten("#3D4758",0.08) : "#2A5582";

  // ── TEST ────────────────────────────────────────────────────────────────
  const _tsBg       = isWarm   ? "rgba(63,97,148,0.90)"        : isNordic ? "rgba(49,80,122,0.20)"       : _hexToRgba(_lighten(_slatePurple,0.40),0.80);
  const _tsTxt      = isWarm   ? _onFill                       : isNordic ? "#2A4569"                   : _darken(_slatePurple,0.40);
  const _tsBorder   = isWarm   ? "#3F6194"                     : isNordic ? "#31507A"                   : _slatePurple;
  const _tsHover    = isWarm   ? "rgba(63,97,148,1)"           : isNordic ? "rgba(49,80,122,0.9)"       : _hexToRgba(_lighten(_slatePurple,0.28),0.90);
  const _tsHoverTxt = isNordic ? "#ffffff" : _tsTxt;

  // ── DANGER / REMOVE ─────────────────────────────────────────────────────
  const _dnBg     = isWarm ? "rgba(143,63,59,0.85)" : "rgba(170,74,68,0.92)";
  const _dnTxt    = _onFill;
  const _dnBorder = isWarm ? "#8F3F3B"              : "#AA4A44";
  const _dnHover  = isWarm ? "rgba(143,63,59,1)"    : "rgba(150,62,57,1)";

  // ── SUCCESS / CONFIRM (btn-success) ─────────────────────────────────────
  const _sucBg     = isWarm ? "rgba(31,90,58,0.82)"  : "rgba(47,107,79,0.88)";
  const _sucTxt    = _onFill;
  const _sucBorder = isWarm ? "#1F5A3A"              : "#2F6B4F";
  const _sucHover  = isWarm ? "rgba(31,90,58,1)"     : "rgba(39,92,67,1)";

  // ── CLOSE ───────────────────────────────────────────────────────────────
  const _clBg        = isWarm ? "rgba(61,71,88,0.78)" : _hexToRgba("#3D4758",0.20);
  const _clTxt       = isWarm ? _onFill               : "#3D4758";
  const _clBorder    = "#3D4758";
  const _clHoverBg   = "rgba(61,71,88,0.95)";
  const _clHoverText = "#ffffff";

  return {
    dark: false,
    bg:_bg, surface:_surface, card:_card, border:_border,
    text:_text, muted:_muted, accent:_accent, accentText:_accentText, header:_header,
    glow:_hexToRgba(_accent, 0.10),
    hover:_hover, alt:_alt, input:_input,
    onAccent: _contrastOn(_accent),
    shadow:"rgba(60,45,30,.10)", btnBW:"1.5px",
    // Semantic tokens — always 6-digit hex so an alpha suffix can be appended
    danger:_dTx, success:_okFg, warning:"#7A5600", caution:"#9A4416", info:"#2B5F96",
    toggleOff:_border, codeBg:_bg, codeText:_text,
    // Buttons — primary
    btnPrimBg:_pBg, btnPrimText:_pTxt, btnPrimBorder:_pBorder,
    btnPrimHoverBg:_pHover, btnPrimActiveBg:_pActive,
    btnSecBg:_card, btnSecText:_text,
    // Buttons — danger / remove
    btnDangerBg:_dnBg, btnDangerText:_dnTxt, btnDangerBorder:_dnBorder, btnDangerHoverBg:_dnHover,
    // Buttons — close
    btnCloseBg:_clBg, btnCloseText:_clTxt, btnCloseBorder:_clBorder, btnCloseOpacity:"1", btnCloseHoverBg:_clHoverBg, btnCloseHoverText:_clHoverText,
    // Buttons — test
    btnTestBg:_tsBg, btnTestText:_tsTxt, btnTestBorder:_tsBorder, btnTestHoverBg:_tsHover, btnTestHoverText:_tsHoverTxt,
    btnSuccessBg:_sucBg, btnSuccessText:_sucTxt, btnSuccessBorder:_sucBorder, btnSuccessHoverBg:_sucHover,
    btnGhost:_card,
    checkBg:_card, checkBorder:_border, checkText:_text,
    scBorder:_border, toastBg:_text, toastBorder:_border, toastText:_bg,
    // The toast surface is inverted (dark) in light themes, so its status
    // icons need their own bright tones — the page-level ones are too dark.
    toastOk:"#6EE7A0", toastErr:"#FF9A94", toastInfo:"#C9D4E6",
    rowOdd:_rowOdd, rowEven:_rowEven, rowHover:_rowHov,
    navOn:  isNordic ? "#D8DEE9" : isSlate ? "#DAE1EB" : "#F3EEE8",
    navOnText:_accentText,
    // Icon colours — accent-derived, never gray
    iconAction:_hexToRgba(_accentText, 0.80), iconSubtle:_hexToRgba(_accentText, 0.50),
    iconPrimary:_text, iconSecondary:_hexToRgba(_text, 0.82),
    // Add App button
    addBg:"rgba(5,46,22,.66)", addBorder:"rgba(5,46,22,.74)", addHoverBg:"rgba(5,46,22,.78)", addText:"#F7F3EE",
    // Green glow — only in light themes, boosted for visibility
    successGlow:"0 0 18px rgba(34,197,94,.25)",
    // Status map — identical tokens used by ALL views (grid, table, dashboard)
    statusMap:{
      "up-to-date":{ fg:_okFg, bg:_okBg,   border:_okBd },
      "outdated":  { fg:_dTx,  bg:_dBg,    border:_dBd  },
      "pinned":    { fg:"#5F577F", bg:"rgba(117,109,149,.10)", border:"#B4AECB" },
      "unknown":   { fg:_muted,   bg:"rgba(0,0,0,.04)",        border:_border   },
      "error":     { fg:"#9A4416", bg:"rgba(176,80,32,.10)", border:"rgba(176,80,32,.38)" },
    },
  };
}

/**
 * Build the full token object for a preset / mode / accent combination.
 * Pure function — safe to memoise on its three inputs.
 */
export function buildPalette({ dark, preset, accent }) {
  const meta    = presetMeta(preset);
  const _accent = isHex(accent) ? accent : meta.accent;
  return dark ? buildDark(preset, _accent) : buildLight(preset, _accent);
}
