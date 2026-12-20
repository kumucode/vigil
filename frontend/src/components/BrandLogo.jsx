import React from "react";
import logoUrl from "../assets/vigil-logo.png";

/**
 * BrandLogo — Vigil's official logo (the gold squirrel with the radar dish).
 * Used wherever no custom logo has been uploaded: top bar, login and
 * change-password screens, Settings → Branding preview.
 *
 * The artwork is landscape (~1.45 : 1). It is ALWAYS sized by height with an
 * automatic width — never squeezed into a square box, which would shrink it
 * or crop the tail. Source: src/assets/vigil-logo.png (cropped tightly to the
 * artwork with an 8 px margin so the soft shadow is never cut).
 */
export const BRAND_LOGO_URL = logoUrl;

export default function BrandLogo({ height = 36, alt = "Vigil", style }) {
  return (
    <img
      src={logoUrl}
      alt={alt}
      draggable={false}
      style={{ height, width: "auto", maxWidth: "100%", objectFit: "contain", display: "block", flexShrink: 0, ...style }}
    />
  );
}
