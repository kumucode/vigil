/**
 * theme/globalCss.js — Vigil global stylesheet.
 *
 * Split out of hooks/useTheme.js in v3.0. buildCss(C) returns the stylesheet
 * string that App.jsx injects through a single <style> tag. Every colour is
 * read from the token object `C` (theme/palettes.js) — no literal hex values
 * for themeable colours live here.
 *
 * SIZE SCALE (one scale for the whole app — do not add one-off sizes)
 *   text      11 micro-label · 12 caption · 13 secondary · 14 body · 15 emphasis
 *   controls  32 small · 38 topbar · 40 button · 44 input
 *   radius    6 chip · 8 control · 12 panel · 14 card · 16 modal
 *
 * TEXT SAFETY (why words used to clip)
 *   1. Font stacks always end in system fallbacks (--font-ui / --font-mono /
 *      --font-display). Vigil runs on LANs where the Google Fonts CDN may be
 *      unreachable; a bare 'Syne' fell back to Times and broke every metric.
 *   2. Nothing sets a line-height below 1.3 on text that can have descenders.
 *   3. Anything that truncates uses the .trunc pattern (ellipsis + min-width:0)
 *      and carries a title attribute; nothing clips without an ellipsis.
 *   4. Flex/grid children that hold text get min-width:0 so they shrink
 *      instead of pushing siblings out of the box.
 */
export function buildCss(C) {
  const S  = C.statusMap;
  const BW = C.btnBW;
  return `
    :root{
      --font-ui:'Inter',system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;
      --font-display:'Syne','Inter',system-ui,-apple-system,'Segoe UI',sans-serif;
      --font-mono:'Space Mono','SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;
      --descender-safe:.14em;
    }
    *,*::before,*::after{box-sizing:border-box}
    html{-webkit-text-size-adjust:100%}
    body{background:${C.bg};color:${C.text};min-height:100vh;transition:background .3s,color .3s;font-family:var(--font-ui);font-size:14px;font-weight:450;line-height:1.5;-webkit-font-smoothing:antialiased;overflow-x:hidden}
    button,input,textarea,select{font-family:inherit;line-height:inherit;color:inherit}
    code,pre,kbd{font-family:var(--font-mono)}
    ::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-track{background:${C.surface}}::-webkit-scrollbar-thumb{background:${C.border};border-radius:4px}
    @keyframes su{from{transform:translateY(14px);opacity:0}to{transform:translateY(0);opacity:1}}
    @keyframes fadeIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:translateY(0)}}
    @keyframes pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.4;transform:scale(1.35)}}
    @keyframes si{from{transform:translateX(80px);opacity:0}to{transform:translateX(0);opacity:1}}
    @keyframes sp{to{transform:rotate(360deg)}}
    @media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}

    /* Truncation pattern — the ONLY sanctioned way to cut text */
    .trunc{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

    /* ── TOPBAR ── */
    .topbar{position:sticky;top:0;z-index:100;background:${C.header};border-bottom:1px solid ${C.border};box-shadow:0 2px 14px ${C.shadow}}
    .topbar-in{max-width:1600px;margin:0 auto;padding:10px 20px;min-height:60px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
    .logo{display:flex;align-items:center;gap:10px;flex-shrink:0;min-width:0;user-select:none;color:${C.accentText}}
    .logo-mark{display:flex;align-items:center;flex-shrink:0;height:46px;max-width:160px}
    .logo-img{height:44px;width:auto;max-width:160px;object-fit:contain;display:block}
    .logo-text{font-family:var(--font-display);font-weight:700;font-size:19px;line-height:1.3;letter-spacing:.01em;color:${C.accentText};max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-bottom:var(--descender-safe)}
    .search-wrap{position:relative;flex:1 1 220px;max-width:380px;min-width:150px;margin-left:8px}
    .search-ico{position:absolute;left:11px;top:50%;transform:translateY(-50%);color:${C.muted};pointer-events:none;display:flex}
    .search{width:100%;height:38px;background:${C.input};border:1px solid ${C.border};border-radius:8px;padding:0 34px;font-family:var(--font-ui);font-size:14px;color:${C.text};outline:none;transition:border-color .2s,box-shadow .2s}
    .search:focus{border-color:${C.accent};box-shadow:0 0 0 3px ${C.glow}}.search::placeholder{color:${C.muted};opacity:.85}
    .search::-webkit-search-cancel-button{display:none}
    .search-end{position:absolute;right:7px;top:50%;transform:translateY(-50%);display:flex;align-items:center}
    .search-kbd{font-family:var(--font-mono);font-size:11px;line-height:1.3;color:${C.muted};border:1px solid ${C.border};border-radius:5px;padding:1px 6px;background:${C.card};pointer-events:none}
    .search-clear{width:24px;height:24px;border:none;background:transparent;color:${C.muted};border-radius:6px;cursor:pointer;display:flex;align-items:center;justify-content:center}
    .search-clear:hover{background:${C.hover};color:${C.text}}
    .tr{display:flex;align-items:center;gap:8px;margin-left:auto;flex-wrap:wrap;justify-content:flex-end}
    .tb-btn{height:38px;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:0 14px;border-radius:8px;font-family:var(--font-ui);font-weight:600;font-size:13.5px;line-height:1.4;white-space:nowrap;cursor:pointer;background:${C.checkBg};color:${C.checkText};border:1px solid ${C.checkBorder};transition:background .15s,border-color .15s,color .15s,transform .1s;flex-shrink:0}
    .tb-btn:hover:not(:disabled){border-color:${C.accent};color:${C.accentText};background:${C.hover}}
    .tb-btn:disabled{opacity:.6;cursor:progress}
    .tb-btn[aria-expanded="true"]{border-color:${C.accent};color:${C.accentText};background:${C.hover}}
    .tb-btn.tb-icon{width:38px;padding:0}
    .btn-check-updates{position:relative}
    .btn-add-app{background:${C.addBg};color:${C.addText};border-color:${C.addBorder}}
    .btn-add-app:hover:not(:disabled){background:${C.addHoverBg};color:${C.addText};border-color:${C.addBorder};transform:translateY(-1px)}
    .btn-add-app:active{transform:none;filter:brightness(.94)}
    .sched-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0;box-shadow:0 0 0 2px ${C.header}}
    .tb-sep{width:1px;height:22px;background:${C.border};flex-shrink:0}
    .seg{display:inline-flex;align-items:center;gap:2px;height:38px;padding:3px;border:1px solid ${C.border};border-radius:8px;background:${C.checkBg};flex-shrink:0}
    .seg-btn{width:34px;height:30px;border:none;border-radius:6px;background:transparent;color:${C.muted};cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:background .15s,color .15s}
    .seg-btn:hover{color:${C.text};background:${C.hover}}
    .seg-btn.on{background:${C.accent}26;color:${C.accentText};box-shadow:inset 0 0 0 1px ${C.accent}66}
    .avatar{width:24px;height:24px;border-radius:50%;background:${C.accent};color:${C.onAccent};font-size:12px;font-weight:700;line-height:1;display:inline-flex;align-items:center;justify-content:center;text-transform:uppercase;flex-shrink:0}
    @media(max-width:1180px){.tb-btn .tb-label-opt{display:none}.tb-btn.tb-collapse{width:38px;padding:0}.tb-collapse .sched-dot{position:absolute;top:5px;right:5px}}
    @media(max-width:860px){.search-wrap{order:10;flex:1 1 100%;max-width:none;margin-left:0}.search-kbd{display:none}}
    @media(max-width:560px){.topbar-in{padding:8px 12px;gap:8px}.tr{gap:5px}.logo-text{display:none}.topbar .tb-sep,.toolbar .tb-sep{display:none}.tb-btn .tb-label{display:none}.tb-btn{width:36px;height:36px;padding:0}.tb-theme{display:none}.seg{height:36px}.seg-btn{width:31px;height:28px}}

    /* ── POPOVER MENUS (topbar, backup, user) ── */
    .menu-wrap{position:relative;display:inline-flex}
    .menu{position:absolute;top:calc(100% + 6px);right:0;z-index:1000;min-width:250px;max-width:min(320px,calc(100vw - 24px));padding:6px;border-radius:12px;background:${C.surface};border:1px solid ${C.border};box-shadow:0 10px 36px rgba(0,0,0,.30);animation:fadeIn .13s ease}
    .menu-head{padding:8px 12px 6px;font-size:12px;color:${C.muted};line-height:1.45;overflow-wrap:anywhere}
    .menu-head strong{color:${C.text};font-weight:700}
    .menu-item{display:flex;align-items:flex-start;gap:10px;width:100%;padding:9px 12px;border-radius:8px;background:transparent;border:none;cursor:pointer;text-align:left;color:${C.text};transition:background .12s;line-height:1.45}
    .menu-item:hover,.menu-item:focus-visible{background:${C.hover}}
    .menu-item-ico{flex-shrink:0;margin-top:2px;color:${C.accentText};display:flex}
    .menu-item.danger .menu-item-ico,.menu-item.danger .menu-item-label{color:${C.danger}}
    .menu-item-body{min-width:0;flex:1}
    .menu-item-label{display:block;font-size:13.5px;font-weight:600}
    .menu-item-hint{display:block;font-size:12px;color:${C.muted};margin-top:1px}
    .menu-caret{display:inline-flex;transition:transform .18s}.menu-caret.open{transform:rotate(180deg)}
    .menu-sep{height:1px;background:${C.border};margin:5px 6px}

    /* ── BUTTONS ── */
    .btn{font-family:var(--font-ui);font-weight:600;font-size:14px;border-radius:8px;padding:8px 16px;min-height:40px;cursor:pointer;transition:background .15s,border-color .15s,color .15s,transform .1s,box-shadow .15s;display:inline-flex;align-items:center;justify-content:center;gap:7px;white-space:nowrap;line-height:1.4;border:1px solid ${C.border};background:${C.card};color:${C.text};min-width:fit-content;flex-shrink:0}
    .btn:disabled{opacity:.45;cursor:not-allowed;transform:none!important}
    .btn-sm{padding:4px 12px;min-height:32px;font-size:13px;border-radius:7px}

    /* Primary — theme-aware (Save, Upload Logo, Regenerate Agent Token) */
    .btn-primary,.btn-green,.btn-p,.btn-save{background:${C.btnPrimBg};color:${C.btnPrimText};border:${BW} solid ${C.btnPrimBorder};box-shadow:0 1px 3px ${C.shadow}}
    .btn-primary:hover,.btn-green:hover,.btn-p:hover,.btn-save:hover{background:${C.btnPrimHoverBg};color:${C.btnPrimText};transform:translateY(-1px)}
    .btn-primary:active,.btn-green:active,.btn-p:active,.btn-save:active{background:${C.btnPrimActiveBg};transform:translateY(0)}

    /* Close / cancel */
    .btn-secondary,.btn-cancel,.btn-close{background:${C.btnCloseBg};color:${C.btnCloseText};border:${BW} solid ${C.btnCloseBorder}}
    .btn-secondary:hover,.btn-cancel:hover,.btn-close:hover{background:${C.btnCloseHoverBg};color:${C.btnCloseHoverText};border-color:${C.btnCloseHoverBg}}
    .btn-g{background:${C.btnGhost};color:${C.text};border:1px solid ${C.border}}
    .btn-g:hover{border-color:${C.accent};color:${C.accentText}}

    /* Danger / Remove */
    .btn-danger,.btn-d{background:${C.btnDangerBg};color:${C.btnDangerText};border:${BW} solid ${C.btnDangerBorder}}
    .btn-danger:hover,.btn-d:hover{background:${C.btnDangerHoverBg};border-color:${C.btnDangerBorder}}
    .btn-w{background:${C.warning}1c;color:${C.warning};border:1px solid ${C.warning}66}.btn-w:hover{background:${C.warning}2e;border-color:${C.warning}}
    .btn-g.btn-warn-hover:hover{border-color:${C.info}!important;color:${C.info}!important;background:${C.info}1a!important}
    .btn-g.btn-danger-hover:hover{border-color:${C.danger}!important;color:${C.danger}!important;background:${C.danger}14!important}

    /* Test */
    .btn-blue,.btn-test{background:${C.btnTestBg};color:${C.btnTestText};border:${BW} solid ${C.btnTestBorder}}
    .btn-blue:hover,.btn-test:hover{background:${C.btnTestHoverBg};color:${C.btnTestHoverText};transform:translateY(-1px)}

    /* Success / Confirm */
    .btn-success{background:${C.btnSuccessBg};color:${C.btnSuccessText};border:${BW} solid ${C.btnSuccessBorder}}
    .btn-success:hover{background:${C.btnSuccessHoverBg};color:${C.btnSuccessText};transform:translateY(-1px)}

    /* Selectable option buttons (schedule mode, interval, weekday) */
    .opt-btn{font-family:var(--font-ui);font-weight:700;font-size:13px;line-height:1.4;padding:7px 14px;border-radius:8px;cursor:pointer;border:1px solid ${C.border};background:transparent;color:${C.muted};transition:all .15s;text-align:center;min-width:0}
    .opt-btn:hover{border-color:${C.accent};color:${C.text}}
    .opt-btn.on{background:${C.accent}22;color:${C.accentText};border-color:${C.accent}}
    .opt-btn small{display:block;font-size:11.5px;font-weight:500;opacity:.85;margin-top:1px}

    /* Toggle switch */
    .switch{width:42px;height:24px;border-radius:12px;cursor:pointer;transition:background .2s;flex-shrink:0;position:relative;background:${C.toggleOff};border:none;padding:0}
    .switch::after{content:"";position:absolute;top:4px;left:4px;width:16px;height:16px;border-radius:50%;background:#fff;transition:left .2s;box-shadow:0 1px 3px rgba(0,0,0,.3)}
    .switch.on{background:${C.success}}.switch.on::after{left:22px}

    /* ── ICON ACTIONS — accent-derived, never gray ── */
    .ic-action{width:30px;height:30px;background:transparent;border:none;cursor:pointer;padding:0;display:inline-flex;align-items:center;justify-content:center;border-radius:7px;color:${C.iconAction};transition:color .12s,background .12s;flex-shrink:0}
    .ic-action:hover:not(:disabled){color:${C.accentText};background:${C.hover}}
    .ic-action:disabled{opacity:.3;cursor:default}
    .ic-action.idle{color:${C.iconSubtle}}
    .ic-action.deploy{color:${C.success}}.ic-action.deploy:hover:not(:disabled){color:${C.success};background:${C.success}1f}
    .ic-action.warn{color:${C.warning}}.ic-action.warn:hover:not(:disabled){color:${C.warning};background:${C.warning}1f}
    .ic-action.del:hover:not(:disabled){color:${C.danger};background:${C.danger}18}
    .ic-action.more{border:1px solid ${C.border};background:${C.card};color:${C.text}}
    .ic-action.more:hover{border-color:${C.accent};color:${C.accentText};background:${C.card}}
    .ic-btn{height:38px;min-width:38px;background:${C.card};border:1px solid ${C.border};border-radius:8px;padding:0 10px;cursor:pointer;font-size:15px;transition:all .18s;color:${C.text};line-height:1;display:inline-flex;align-items:center;justify-content:center}
    .ic-btn:hover{border-color:${C.accent};color:${C.accentText}}.ic-btn.on{background:${C.accent}22;border-color:${C.accent};color:${C.accentText}}
    .text-btn{background:transparent;border:none;cursor:pointer;font-family:var(--font-ui);font-size:12px;font-weight:600;line-height:1.4;color:${C.muted};padding:3px 7px;border-radius:5px;transition:color .12s,background .12s;white-space:nowrap}
    .text-btn:hover{color:${C.accentText};background:${C.hover}}

    /* ── LAYOUT ── */
    .main{max-width:1600px;margin:0 auto;padding:20px}
    @media(max-width:560px){.main{padding:14px 12px}}
    .stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin-bottom:18px}
    .sc{background:${C.surface};border:1px solid ${C.border};border-top:3px solid var(--sc-color,${C.border});border-radius:14px;padding:14px 18px;min-width:0;transition:transform .2s,box-shadow .2s,border-color .2s;cursor:pointer;user-select:none;display:flex;flex-direction:column;justify-content:center;text-align:left;font-family:var(--font-ui);color:${C.text}}
    .sc:hover{transform:translateY(-1px);box-shadow:0 6px 20px ${C.shadow}}
    .sc.on{border-color:var(--sc-color,${C.accent});box-shadow:0 0 0 1px var(--sc-color,${C.accent})}
    .sv{font-size:32px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums}
    .sl{font-size:12.5px;color:${C.muted};text-transform:uppercase;letter-spacing:.06em;font-weight:600;margin-top:2px;line-height:1.45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    @media(max-width:900px){.stats{grid-template-columns:repeat(3,minmax(0,1fr))}}
    @media(max-width:520px){.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.sv{font-size:26px}}

    /* ── TOOLBAR / FILTERS ── */
    .toolbar{display:flex;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap}
    .toolbar-group{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    .toolbar-spacer{flex:1}
    .pill{font-family:var(--font-ui);font-size:12px;font-weight:700;line-height:1.4;padding:5px 13px;border-radius:999px;border:1px solid ${C.border};background:transparent;color:${C.muted};cursor:pointer;transition:all .15s;text-transform:uppercase;letter-spacing:.4px;white-space:nowrap;display:inline-flex;align-items:center;gap:6px}
    .pill:hover{border-color:${C.accent};color:${C.text}}
    .pill.on{background:${C.accent};border-color:${C.accent};color:${C.onAccent}}
    .pill-count{font-size:11px;font-weight:700;opacity:.75;font-variant-numeric:tabular-nums}
    .cat-selector{position:relative;display:inline-block}
    .cat-selector-btn{font-family:var(--font-ui);font-size:12px;font-weight:700;line-height:1.4;padding:5px 12px;border-radius:999px;border:1px solid ${C.border};background:${C.card};color:${C.muted};cursor:pointer;transition:all .18s;text-transform:uppercase;letter-spacing:.5px;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;max-width:260px}
    .cat-selector-btn:hover,.cat-selector-btn.open{border-color:${C.accent};color:${C.accentText}}
    .cat-selector-btn.active{border-color:var(--cat-color,${C.accent});color:${C.text}}
    .cat-panel{position:absolute;top:calc(100% + 6px);right:0;z-index:150;background:${C.surface};border:1px solid ${C.border};border-radius:12px;padding:6px;min-width:230px;max-width:min(300px,calc(100vw - 24px));box-shadow:0 8px 32px rgba(0,0,0,.35);animation:fadeIn .12s ease}
    .cat-panel-search{width:100%;background:${C.input};border:1px solid ${C.border};border-radius:7px;color:${C.text};font-family:var(--font-ui);font-size:13px;font-weight:500;padding:7px 10px;outline:none;margin-bottom:4px}
    .cat-panel-search:focus{border-color:${C.accent}}
    .cat-panel-scroll{max-height:260px;overflow-y:auto}
    .cat-row{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:7px;cursor:pointer;font-family:var(--font-ui);font-size:12.5px;font-weight:600;line-height:1.4;transition:background .12s;color:${C.text};overflow-wrap:anywhere}
    .cat-row:hover{background:${C.hover}}.cat-row.sel{background:${C.accent}1c;color:${C.accentText}}
    .cat-row-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0}
    .cat-row-count{margin-left:auto;font-size:11.5px;color:${C.muted};font-weight:600;flex-shrink:0;padding-left:8px}
    .cat-panel-footer{border-top:1px solid ${C.border};margin-top:4px;padding-top:4px}
    .sort-btn{font-family:var(--font-ui);font-size:12px;font-weight:700;line-height:1.4;padding:5px 11px;border-radius:8px;border:1px solid ${C.border};background:${C.card};color:${C.muted};cursor:pointer;transition:all .18s;display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
    .sort-btn:hover{color:${C.text};border-color:${C.accent}}
    .sort-btn.on{color:${C.accentText};border-color:${C.accent};background:${C.accent}18}

    /* ── GRID CARDS ── */
    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(330px,100%),1fr));gap:13px}
    .card{background:${C.surface};border:1px solid ${C.border};border-radius:14px;padding:16px;transition:border-color .22s,box-shadow .22s,transform .22s;position:relative;min-width:0;display:flex;flex-direction:column}
    .card:hover{border-color:${C.accent}55;transform:translateY(-2px);box-shadow:0 6px 26px ${C.glow}}
    .card.outdated{border-color:${S.outdated.border}}
    .card.outdated:hover{border-color:${S.outdated.fg};box-shadow:0 6px 16px ${S.outdated.border}}
    .card.up-to-date{border-color:${S["up-to-date"].border}}
    .card.up-to-date:hover{border-color:${S["up-to-date"].fg};box-shadow:${C.successGlow || `0 6px 16px ${S["up-to-date"].bg}`}}
    .card.pinned{border-color:${S.pinned.border}}.card.pinned:hover{border-color:${S.pinned.fg}}
    .card.unknown{border-color:${S.unknown.border}}.card.unknown:hover{border-color:${S.unknown.fg}}
    .card.error{border-color:${S.error.border}}.card.error:hover{border-color:${S.error.fg};box-shadow:0 6px 16px ${S.error.border}}
    .ch{display:flex;align-items:flex-start;gap:10px;margin-bottom:12px}
    .ct{flex:1;min-width:0}
    .ct-top{display:flex;align-items:flex-start;gap:8px}
    .cn{flex:1;min-width:0;font-size:15px;font-weight:700;line-height:1.35;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;padding-bottom:var(--descender-safe)}
    .ci{font-size:12px;line-height:1.5;color:${C.muted};font-family:var(--font-mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;cursor:pointer;transition:color .15s}
    .ci:hover{color:${C.accentText}}
    /* Status badge — shared semantic token, same rendering everywhere */
    .sb{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;line-height:1.4;text-transform:uppercase;letter-spacing:.5px;padding:3px 9px;border-radius:999px;flex-shrink:0;white-space:nowrap;margin-top:1px}
    .sb-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0;background:currentColor}

    /* ── COMPACT TABLE ── */
    .ct-wrap{background:${C.surface};border:1px solid ${C.border};border-radius:14px;overflow:hidden;width:100%;min-width:0}
    .ct-scroll{overflow-x:auto}
    .ct-grid{min-width:1040px}
    .ct-head{display:grid;align-items:stretch;min-height:44px;background:${C.card};border-bottom:1px solid ${C.border}}
    .ct-th{font-size:12px;font-weight:700;line-height:1.4;text-transform:uppercase;letter-spacing:.06em;color:${C.muted};padding:10px 12px;white-space:nowrap;position:relative;display:flex;align-items:center;gap:4px;user-select:none;min-width:0}
    .ct-th-cat,.ct-th-status{justify-content:center}.ct-th-ver,.ct-th-actions{justify-content:flex-end}
    .ct-resize{position:absolute;right:-4px;top:0;bottom:0;width:8px;cursor:col-resize;z-index:10;display:flex;align-items:center;justify-content:center}
    .ct-resize::after{content:"";width:2px;height:55%;border-radius:1px;background:${C.border};transition:background .12s}
    .ct-resize:hover::after{background:${C.accent}}
    .ct-tr{display:grid;align-items:center;min-height:60px;border-bottom:1px solid ${C.border};transition:background .1s}
    .ct-tr:last-child{border-bottom:none}
    .ct-tr:nth-child(odd){background:${C.rowOdd}}.ct-tr:nth-child(even){background:${C.rowEven}}
    .ct-tr:hover{background:${C.rowHover}}
    .ct-tr:focus-visible{outline:2px solid ${C.accent};outline-offset:-2px}
    .ct-tr.outdated{box-shadow:inset 3px 0 0 ${S.outdated.fg}}
    .ct-cell{padding:8px 12px;min-width:0}
    .ct-cell-drag{padding:0;display:flex;align-items:center;justify-content:center;color:${C.iconSubtle}}
    .ct-cell-app{display:flex;align-items:center;gap:10px}
    .ct-cell-center{display:flex;align-items:center;justify-content:center}
    .ct-name{font-size:14.5px;font-weight:700;color:${C.text};line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ct-img{font-size:12.5px;line-height:1.5;color:${C.muted};font-family:var(--font-mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ct-cat{display:inline-block;max-width:100%;font-size:12px;font-weight:600;line-height:1.5;padding:2px 9px;border-radius:6px;background:${C.hover};color:${C.muted};border:1px solid ${C.border};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;vertical-align:middle}
    .ct-ver{font-family:var(--font-mono);font-size:13px;line-height:1.6;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:${C.muted};transition:color .15s,opacity .15s}
    .ct-ver.click{cursor:pointer}.ct-ver.click:hover{color:${C.accentText}}
    .ct-actions{display:flex;align-items:center;justify-content:flex-end;gap:1px}

    /* ── VERSION BOXES ── */
    .cv{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;margin-bottom:11px}
    .vb{background:${C.surface};border:1px solid ${C.border};border-radius:8px;padding:9px 12px;min-width:0;transition:border-color .15s}
    .vb.click{cursor:pointer}.vb.click:hover{border-color:${C.accent}88}
    .vl{font-size:11px;color:${C.muted};text-transform:uppercase;letter-spacing:.6px;font-weight:700;margin-bottom:3px;line-height:1.45}
    .vv{font-family:var(--font-mono);font-size:14px;font-weight:700;line-height:1.45;overflow-wrap:anywhere}
    .cf{display:flex;flex-direction:column;gap:6px;margin-top:auto}
    .cf-tags{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-height:24px}
    .cf-foot{display:flex;align-items:center;justify-content:flex-end;min-height:30px;gap:2px;flex-wrap:wrap}
    .tag{font-size:11.5px;font-weight:700;line-height:1.45;text-transform:uppercase;letter-spacing:.4px;padding:2px 8px;border-radius:6px;max-width:100%;overflow-wrap:anywhere;color:${C.muted};border:1px solid ${C.border}}
    .ch-pill{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:700;line-height:1.45;padding:2px 8px;border-radius:6px;background:transparent;color:${C.muted};border:1px solid ${C.border};transition:background .18s,color .18s,border-color .18s;white-space:nowrap;text-decoration:none}
    .drag-handle{color:${C.iconSubtle};cursor:grab;padding:0 1px;user-select:none;transition:color .15s;display:flex;align-items:center;align-self:center}
    .drag-handle:hover,.card:hover .drag-handle{color:${C.iconAction}}
    .drag-over-card{outline:2px dashed ${C.accent};outline-offset:-2px}
    .err-msg{font-size:12px;line-height:1.5;color:${C.caution};background:${C.caution}14;border:1px solid ${C.caution}33;border-radius:6px;padding:6px 9px;margin-bottom:10px;font-family:var(--font-mono);overflow-wrap:anywhere;cursor:pointer}
    .err-msg-text{white-space:pre-line;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
    .err-msg.open{max-height:14em;overflow-y:auto;cursor:text}.err-msg.open .err-msg-text{display:block;-webkit-line-clamp:unset}

    /* ── DROPDOWNS (card menus) ── */
    .dd-wrap{position:relative;display:inline-flex;align-items:center;gap:1px;isolation:isolate}
    .dd-menu{position:absolute;right:0;top:calc(100% + 4px);background:${C.surface};border:1px solid ${C.border};border-radius:10px;padding:5px;min-width:190px;z-index:999;box-shadow:0 8px 32px rgba(0,0,0,.35);animation:fadeIn .15s ease}
    .dd-item{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:7px;font-size:13.5px;font-weight:550;cursor:pointer;transition:background .14s;color:${C.text};white-space:nowrap;line-height:1.45}
    .dd-item:hover{background:${C.hover}}.dd-item.danger{color:${C.danger}}.dd-item.danger:hover{background:${C.danger}18}
    .dd-item.sel{color:${C.accentText};font-weight:700}
    .dd-sep{height:1px;background:${C.border};margin:4px 0}
    .dd-lbl{padding:6px 12px 2px;font-size:11px;line-height:1.4;color:${C.muted};font-weight:700;text-transform:uppercase;letter-spacing:.5px}
    .dd-sub{position:absolute;left:calc(100% + 4px);top:-6px;background:${C.surface};border:1px solid ${C.border};border-radius:10px;padding:5px;min-width:190px;max-height:320px;overflow-y:auto;box-shadow:0 8px 32px rgba(0,0,0,.35);z-index:9999}
    .dd-menu.sub-left .dd-sub{left:auto;right:calc(100% + 4px)}

    /* ── OVERLAYS / MODALS ── */
    .ov,.sw{position:fixed;inset:0;background:rgba(0,0,0,.62);backdrop-filter:blur(4px);z-index:200;display:flex;align-items:center;justify-content:center;padding:20px}
    .modal{background:${C.surface};border:1px solid ${C.border};border-radius:16px;padding:26px 28px 24px;width:100%;max-width:520px;animation:su .2s ease;max-height:90vh;overflow-y:auto;box-shadow:0 16px 48px rgba(0,0,0,.22);position:relative}
    .modal-lg{max-width:780px}
    .sw-panel{background:${C.surface};border:1px solid ${C.border};border-radius:18px;width:min(1180px,100%);height:min(860px,92vh);display:grid;grid-template-columns:230px minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto;overflow:hidden;animation:su .2s ease;box-shadow:0 24px 80px rgba(0,0,0,.28)}
    .sw-header{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 24px;border-bottom:1px solid ${C.border};background:${C.surface}}
    .sw-title{font-size:20px;font-weight:800;color:${C.text};line-height:1.4;letter-spacing:-.2px}
    .sw-body{display:contents}
    .sw-sidebar{grid-row:2;border-right:1px solid ${C.border};padding:16px 12px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;min-height:0;background:${C.alt}}
    .sw-nav{display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:9px;cursor:pointer;font-family:var(--font-ui);font-size:15px;font-weight:600;line-height:1.45;color:${C.muted};border:none;background:transparent;text-align:left;width:100%;transition:background .15s,color .15s;min-height:44px;flex-shrink:0}
    .sw-nav:hover{background:${C.hover};color:${C.text}}
    .sw-nav.on{background:${C.navOn};color:${C.navOnText};font-weight:700;box-shadow:0 1px 6px ${C.shadow},inset 0 0 0 1px ${C.border}}
    .sw-content{grid-row:2;overflow-y:auto;padding:26px 30px;min-width:0}
    .sw-footer{grid-column:1/-1;display:flex;align-items:center;justify-content:flex-end;gap:10px;padding:14px 24px;border-top:1px solid ${C.border};flex-wrap:wrap}
    @media(max-width:760px){
      .ov,.sw{padding:10px}
      .sw-panel{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(0,1fr) auto;height:94vh}
      .sw-sidebar{grid-row:2;flex-direction:row;overflow-x:auto;overflow-y:hidden;border-right:none;border-bottom:1px solid ${C.border};padding:8px 10px}
      .sw-nav{width:auto;white-space:nowrap;min-height:38px;padding:7px 12px;font-size:14px}
      .sw-content{grid-row:3;padding:18px 16px}
      .modal{padding:22px 18px 18px}
    }
    .mt{font-size:20px;font-weight:800;margin-bottom:18px;line-height:1.4;overflow-wrap:anywhere;padding-right:34px}
    .modal-header{position:relative;margin-bottom:18px}
    .modal-header .mt{margin-bottom:0}
    .modal-close{position:absolute;top:14px;right:14px;width:32px;height:32px;border:none;background:transparent;color:${C.muted};cursor:pointer;border-radius:8px;display:flex;align-items:center;justify-content:center;transition:background .12s,color .12s;padding:0;flex-shrink:0;z-index:2}
    .modal-header .modal-close{top:-4px;right:-8px}
    .modal-close:hover{background:${C.hover};color:${C.text}}
    .panel{background:${C.card};border:1px solid ${C.border};border-radius:12px;padding:16px 18px;margin-bottom:16px}
    .panel-title{font-size:14.5px;font-weight:700;color:${C.text};line-height:1.45;margin-bottom:10px}
    .sub-label{font-size:12.5px;font-weight:600;color:${C.muted};line-height:1.45;margin-bottom:8px}
    .micro-label{font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.7px;line-height:1.45;color:${C.muted}}
    .code-chip{font-family:var(--font-mono);font-size:.92em;background:${C.codeBg};color:${C.codeText};border:1px solid ${C.border};padding:0 5px;border-radius:4px;overflow-wrap:anywhere}

    /* ── FORM ELEMENTS ── */
    .fg2{margin-bottom:20px}
    .fl{font-size:12.5px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:${C.text};margin-bottom:8px;display:block;line-height:1.45}
    .fl-opt{color:${C.muted};font-weight:500;text-transform:none;letter-spacing:0;margin-left:4px}
    .fi{width:100%;background:${C.input};border:1px solid ${C.border};border-radius:8px;padding:10px 14px;font-family:var(--font-mono);font-size:14px;color:${C.text};outline:none;transition:border-color .2s,box-shadow .2s;line-height:1.5;min-height:44px}
    .fi:focus{border-color:${C.accent};box-shadow:0 0 0 3px ${C.glow}}.fi::placeholder{color:${C.muted};opacity:.7}.fi:disabled{opacity:.55}
    .fi-ta{resize:vertical;min-height:140px;line-height:1.6}
    .fs{width:100%;background-color:${C.input};border:1px solid ${C.border};border-radius:8px;padding:10px 34px 10px 14px;font-family:var(--font-ui);font-size:14px;line-height:1.5;color:${C.text};outline:none;cursor:pointer;appearance:none;min-height:44px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%23808094' d='M6 8L1 3h10z'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 12px center;text-overflow:ellipsis}
    .fs:focus{border-color:${C.accent}}
    .fs option{background:${C.surface};color:${C.text}}
    .fh{font-size:13px;color:${C.muted};margin-top:7px;line-height:1.55}
    .fh a,.link{color:${C.accentText};cursor:pointer;text-decoration:underline;text-underline-offset:2px}
    .prev{background:${C.card};border:1px solid ${C.border};border-radius:9px;padding:13px;margin-top:10px}
    .pr{display:flex;align-items:center;gap:9px;font-size:13px;margin-bottom:6px;min-width:0}.pr:last-child{margin:0}
    .pk{color:${C.muted};font-size:11.5px;text-transform:uppercase;letter-spacing:.5px;font-weight:700;width:76px;flex-shrink:0}
    .pv{font-family:var(--font-mono);font-size:12.5px;min-width:0;overflow-wrap:anywhere}
    .ma{display:flex;gap:10px;justify-content:flex-end;margin-top:20px;flex-wrap:wrap}
    .ma-sticky{position:sticky;bottom:-24px;margin:20px -28px -24px;padding:14px 28px;background:${C.surface};border-top:1px solid ${C.border};z-index:3}
    @media(max-width:760px){.ma-sticky{bottom:-18px;margin:20px -18px -18px;padding:12px 18px}}

    /* ── STATUS & MISC ── */
    .warn-banner{background:${C.warning}1c;border:1px solid ${C.warning}55;border-radius:8px;padding:10px 14px;font-size:13px;line-height:1.5;color:${C.warning};margin-bottom:16px;display:flex;align-items:center;gap:8px}
    .warn-banner strong{color:inherit}
    .css-editor{width:100%;background:${C.input};border:1px solid ${C.border};border-radius:9px;padding:12px 14px;font-family:var(--font-mono);font-size:12.5px;line-height:1.6;color:${C.text};outline:none;resize:vertical;min-height:190px;transition:border-color .2s;tab-size:2}
    .css-editor:focus{border-color:${C.accent}}
    .icon-upload-area{display:flex;align-items:center;gap:14px;background:${C.card};border:1px solid ${C.border};border-radius:10px;padding:12px 14px;margin-bottom:16px}
    .icon-upload-hint{font-size:12.5px;color:${C.muted};line-height:1.5;margin-bottom:8px}
    .icon-results{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:6px;max-height:212px;overflow-y:auto;margin-top:8px;padding:2px}
    .icon-result{display:flex;flex-direction:column;align-items:center;gap:5px;padding:8px 4px;border-radius:8px;border:1px solid ${C.border};background:${C.card};cursor:pointer;min-width:0;transition:border-color .12s,background .12s;color:${C.muted}}
    .icon-result:hover{border-color:${C.accent};background:${C.hover}}
    .icon-result.on{border-color:${C.accent};box-shadow:inset 0 0 0 1px ${C.accent}}
    .icon-result img{width:30px;height:30px;object-fit:contain}
    .icon-result span{font-size:11px;line-height:1.3;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .hist-row{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid ${C.border};min-width:0}
    .hist-row:last-child{border-bottom:none}
    .hist-bump{font-size:11px;font-weight:700;line-height:1.4;text-transform:uppercase;padding:2px 7px;border-radius:5px}
    .ir-added{color:${C.success};font-size:13px;margin-bottom:5px;font-weight:600}
    .ir-skip{color:${C.muted};font-size:12.5px}
    .import-result{background:${C.card};border:1px solid ${C.border};border-radius:9px;padding:13px;margin-top:10px}
    .ch-info{background:${C.card};border:1px solid ${C.border};border-radius:10px;padding:12px 14px;margin-bottom:16px}
    .snooze-badge,.ignore-badge{font-size:11.5px;font-weight:600;line-height:1.45;border-radius:6px;padding:2px 7px;display:inline-flex;align-items:center;gap:4px}
    .snooze-badge{color:${C.warning};background:${C.warning}1c;border:1px solid ${C.warning}44}
    .ignore-badge{color:${C.muted};background:${C.surface};border:1px solid ${C.border}}
    .empty{text-align:center;padding:60px 24px;color:${C.muted}}
    .ei{margin-bottom:12px;display:flex;justify-content:center}.et{font-size:19px;font-weight:700;line-height:1.4;color:${C.text};margin-bottom:6px}
    .spin{animation:sp 1s linear infinite;display:inline-flex}
    .toast{position:fixed;bottom:22px;right:22px;z-index:300;max-width:min(440px,calc(100vw - 44px));background:${C.toastBg};border:1px solid ${C.toastBorder};border-radius:11px;padding:11px 16px;font-size:13.5px;font-weight:600;line-height:1.45;color:${C.toastText};box-shadow:0 8px 28px rgba(0,0,0,.32);animation:si .22s ease;display:flex;align-items:flex-start;gap:9px;overflow-wrap:anywhere;white-space:pre-line}
    .toast-ico{display:flex;flex-shrink:0;margin-top:2px}
    .err-inline{background:${C.danger}18;border:1px solid ${C.danger}55;border-radius:8px;padding:9px 12px;font-size:13px;line-height:1.5;color:${C.danger};margin-bottom:14px;overflow-wrap:anywhere;white-space:pre-line}
    .cmd{position:relative;margin-top:6px}
    .cmd pre{background:${C.input};border:1px solid ${C.border};border-radius:7px;padding:8px 58px 8px 11px;margin:0;font-size:12px;color:${C.text};white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}
    .cmd .text-btn{position:absolute;top:4px;right:4px}
    :focus-visible{outline:2px solid ${C.accent};outline-offset:2px;border-radius:4px}
    button:focus-visible,a:focus-visible,[tabindex]:focus-visible{outline:2px solid ${C.accent};outline-offset:2px}
    a{color:${C.accentText}}
  `;
}
