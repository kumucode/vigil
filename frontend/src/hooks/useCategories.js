import { useState, useRef, useCallback, useMemo } from "react";
import { CAT_KEYWORDS } from "../services/categories";
import { fetchCategoriesPublic } from "../services/api";

export const UNCATEGORIZED_COLOR = "#6b6b8a";

/**
 * useCategories — category list, lookups, auto-detection and CRUD.
 *
 * Extracted from App.jsx in v3.0.
 *   api      authenticated fetch wrapper from useAuth
 *   toast    from useToast
 *   setApps  apps setter (deleting a category moves its apps to Uncategorized)
 */
export function useCategories(api, toast, setApps) {
  const [categories, setCategoriesState] = useState([]);
  const categoriesRef = useRef([]);   // always-current copy for autoCategory()
  // Inline category editor: null | "new" | category object
  const [catPopover, setCatPopover] = useState(null);

  const setCategories = useCallback(next => {
    setCategoriesState(prev => {
      const value = typeof next === "function" ? next(prev) : next;
      categoriesRef.current = value;
      return value;
    });
  }, []);

  /** Pre-auth load, so the login screen and first paint have category data. */
  const loadCategoriesPublic = useCallback(async () => {
    try { setCategories(await fetchCategoriesPublic()); } catch (_) {}
  }, [setCategories]);

  const loadCategories = useCallback(async () => {
    try { setCategories(await api("/categories")); } catch (_) {}
  }, [api, setCategories]);

  const catMap = useMemo(() => Object.fromEntries(categories.map(c => [c.key, c])), [categories]);
  const getCatColor = useCallback(k => catMap[k]?.color || UNCATEGORIZED_COLOR, [catMap]);
  const getCatLabel = useCallback(
    k => catMap[k]?.label || (k && k !== "uncategorized" ? k : "Uncategorized"),
    [catMap]
  );

  /** Guess a category key for an image string. */
  const autoCategory = useCallback(img => {
    const l = (img || "").toLowerCase();
    // 1. Built-in keyword map — synchronous, always available
    for (const [key, kws] of Object.entries(CAT_KEYWORDS)) {
      if (kws.some(kw => l.includes(kw))) return key;
    }
    // 2. User-defined categories from the DB
    for (const cat of categoriesRef.current) {
      if (cat.keywords && cat.keywords.some(kw => kw && l.includes(kw.toLowerCase()))) return cat.key;
    }
    return "uncategorized";
  }, []);

  const saveCat = useCallback(async (payload, id) => {
    try {
      if (id) {
        const c = await api(`/categories/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
        setCategories(p => p.map(x => (x.id === id ? c : x)));
        toast("Category updated!");
      } else {
        const c = await api("/categories", { method: "POST", body: JSON.stringify(payload) });
        setCategories(p => [...p, c]);
        toast(`"${c.label}" created!`);
      }
      setCatPopover(null);
    } catch (e) { toast(e.message || "Failed", "error"); }
  }, [api, toast, setCategories]);

  const deleteCat = useCallback(async cat => {
    if (!window.confirm(`Delete "${cat.label}"? Apps will move to Uncategorized.`)) return;
    try {
      await api(`/categories/${cat.id}`, { method: "DELETE" });
      setCategories(p => p.filter(c => c.id !== cat.id));
      setApps(p => p.map(a => (a.category === cat.key ? { ...a, category: "uncategorized" } : a)));
      setCatPopover(null);
      toast("Deleted", "info");
    } catch (e) { toast(e.message || "Failed", "error"); }
  }, [api, toast, setApps, setCategories]);

  return {
    categories, loadCategories, loadCategoriesPublic,
    getCatColor, getCatLabel, autoCategory,
    catPopover, setCatPopover, saveCat, deleteCat,
  };
}
