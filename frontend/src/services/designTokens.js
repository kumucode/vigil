/**
 * services/designTokens.js — non-colour display constants.
 *
 * Colours, button styles, sizes and radii live in ONE place each:
 *   colours / buttons → theme/palettes.js  (the `C` object)
 *   sizes / radii     → theme/globalCss.js (size scale in the file header)
 *
 * The SPACE / RADIUS / BTN / TYPE / FOCUS_RING tables that used to live here
 * were never imported anywhere and described a second, conflicting button
 * system; they were removed in v3.0.
 */

/** Status → short display label (cards, table, filter pills). */
export const STATUS_LABEL = {
  "up-to-date": "OK",
  "outdated":   "Outdated",
  "pinned":     "Pinned",
  "unknown":    "Unknown",
  "error":      "Error",
};
