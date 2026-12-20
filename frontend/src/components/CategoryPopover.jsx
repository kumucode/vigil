import { useState } from "react";
import AccentColorPicker from "./AccentColorPicker";
import Icon from "./Icon";

/**
 * CategoryPopover — create / edit a category.
 *
 * Rendered as a small centred dialog. (Up to v2.7.9 it was an absolutely
 * positioned popover that had lost its anchor in the App.jsx split, so it
 * opened below the bottom of the page where nobody could see it.)
 *
 *   cat       category object to edit, or null to create
 *   onSave(payload, id) · onDelete(cat) · onClose()
 */
export default function CategoryPopover({ cat, onSave, onDelete, onClose, C }) {
  const isNew = !cat;
  const [form, setForm] = useState({
    label: cat?.label || "",
    color: cat?.color || C.accent,
    keywords: cat?.keywords?.join(", ") || "",
    key: "",
  });
  const slug = v => v.toLowerCase().replace(/[^a-z0-9_]/g, "");
  const valid = !!form.label.trim() && (!isNew || !!form.key);

  const handleSave = () => {
    if (!valid) return;
    onSave({
      label: form.label.trim(),
      color: form.color,
      keywords: form.keywords.split(",").map(k => k.trim()).filter(Boolean),
      ...(isNew ? { key: slug(form.key.trim()) } : {}),
    }, cat?.id);
  };

  return (
    <div className="ov" onClick={e => e.target === e.currentTarget && onClose()}
      onKeyDown={e => { if (e.key === "Escape") onClose(); }}>
      <form className="modal" style={{ maxWidth: 420 }} role="dialog" aria-modal="true"
        aria-label={isNew ? "New category" : `Edit category ${cat.label}`}
        onSubmit={e => { e.preventDefault(); handleSave(); }}>
        <div className="modal-header">
          <div className="mt">{isNew ? "New category" : `Edit category — ${cat.label}`}</div>
          <button type="button" className="modal-close" onClick={onClose} title="Close" aria-label="Close"><Icon name="x" size={18}/></button>
        </div>

        <div className="fg2">
          <label className="fl" htmlFor="cat-label">Label</label>
          <input id="cat-label" className="fi" autoFocus value={form.label} placeholder="Display name"
            onChange={e => setForm(f => ({ ...f, label: e.target.value, ...(isNew && !f.keyTouched ? { key: slug(e.target.value.replace(/\s+/g, "_")) } : {}) }))}/>
        </div>

        {isNew && (
          <div className="fg2">
            <label className="fl" htmlFor="cat-key">Key <span className="fl-opt">lowercase id, cannot be changed later</span></label>
            <input id="cat-key" className="fi" value={form.key} placeholder="e.g. homelab"
              onChange={e => setForm(f => ({ ...f, key: slug(e.target.value), keyTouched: true }))}/>
          </div>
        )}

        <div className="fg2">
          <label className="fl">Colour</label>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <AccentColorPicker value={form.color} onChange={c => setForm(f => ({ ...f, color: c }))}/>
            <code style={{ fontSize: 13, color: C.muted }}>{String(form.color).toUpperCase()}</code>
          </div>
        </div>

        <div className="fg2">
          <label className="fl" htmlFor="cat-kw">Keywords <span className="fl-opt">comma-separated</span></label>
          <input id="cat-kw" className="fi" value={form.keywords} placeholder="nginx, caddy, haproxy"
            onChange={e => setForm(f => ({ ...f, keywords: e.target.value }))}/>
          <p className="fh">New apps whose image name contains a keyword are filed here automatically.</p>
        </div>

        <div className="ma" style={{ justifyContent: "space-between" }}>
          <div>{!isNew && <button type="button" className="btn btn-danger" onClick={() => onDelete(cat)}>Delete</button>}</div>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={!valid}>{isNew ? "Create" : "Save"}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
