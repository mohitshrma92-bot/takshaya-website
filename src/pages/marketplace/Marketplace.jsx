import { rupees } from "../../lib/rfqInfo";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { supabase } from "../../lib/supabaseClient";
import { getPhotoUrls } from "../../lib/toolFiles";
import { CATEGORIES, categoryLabel, isTooling, subcategoriesOf, subcategoryLabel } from "../../lib/categories";
import { INDIAN_STATES, TOOL_TYPES, toolTypeLabel } from "../../lib/toolInfo";
import "../../Styles/listings.css";

/*
 * Verified buyers browse approved tools here. The data comes from a view
 * that leaves out the owner's name and id.
 */

export default function Marketplace() {
  const [tools, setTools] = useState([]);
  const [urls, setUrls] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [params, setParams] = useSearchParams();
  const category = CATEGORIES.some((c) => c.value === params.get("category")) ? params.get("category") : "";
  const setCategory = (value) => {
    setType("");
    setSub("");
    setParams(value ? { category: value } : {}, { replace: true });
  };
  const [sub, setSub] = useState("");
  const [dealType, setDealType] = useState("");
  const [type, setType] = useState("");
  const [state, setState] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const { data, error: err } = await supabase
        .from("marketplace_tools")
        .select("id, tool_code, category, subcategory, listing_type, lease_monthly, lease_deposit, tool_type, title, industry, city, state, condition_grade, total_shots, photos")
        .order("created_at", { ascending: false });

      if (!active) return;
      if (err) {
        console.error("Could not load marketplace:", err);
        setError("Could not load tools. Please try again.");
        setLoading(false);
        return;
      }
      setTools(data ?? []);
      setLoading(false);

      const firstPhotos = (data ?? []).map((t) => t.photos?.[0]?.path).filter(Boolean);
      const signed = await getPhotoUrls(firstPhotos);
      if (active) setUrls(signed);
    })();
    return () => {
      active = false;
    };
  }, []);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tools.filter(
      (t) =>
        (!category || t.category === category) &&
        (!sub || t.subcategory === sub) &&
        (!dealType || t.listing_type === dealType) &&
        (!type || t.tool_type === type) &&
        (!state || t.state === state) &&
        (!q || `${t.title} ${t.industry ?? ""} ${t.tool_code}`.toLowerCase().includes(q))
    );
  }, [tools, search, category, sub, dealType, type, state]);

  const counts = useMemo(() => {
    const c = {};
    tools.forEach((t) => { c[t.category] = (c[t.category] ?? 0) + 1; });
    return c;
  }, [tools]);

  return (
    <DashboardLayout>
      <div className="tl-page">
        <div className="tl-head">
          <h1>Marketplace</h1>
          <Link className="tl-btn" to="/rfq/create">Send a requirement</Link>
        </div>

        <div className="mk-cats" role="tablist" aria-label="Categories">
          <button type="button" role="tab" aria-selected={!category} className={!category ? "active" : ""} onClick={() => setCategory("")}>
            All <span>{tools.length}</span>
          </button>
          {CATEGORIES.map((c) => (
            <button
              type="button" role="tab" key={c.value} aria-selected={category === c.value}
              className={category === c.value ? "active" : ""} onClick={() => setCategory(c.value)}
            >
              {c.label} <span>{counts[c.value] ?? 0}</span>
            </button>
          ))}
        </div>
        {category && <p className="tl-hint">{CATEGORIES.find((c) => c.value === category)?.blurb}</p>}

        <div className="tl-filters">
          <input
            placeholder="Search by name, industry or code"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search tools"
          />
          <select value={dealType} onChange={(e) => setDealType(e.target.value)} aria-label="For sale or lease">
            <option value="">Sale and lease</option>
            <option value="sale">For sale</option>
            <option value="lease">For lease</option>
          </select>
          {category && (
            <select value={sub} onChange={(e) => setSub(e.target.value)} aria-label="Sub-category">
              <option value="">All sub-categories</option>
              {subcategoriesOf(category).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          )}
          {(!category || category === "moulds_dies") && (
            <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Tool type">
              <option value="">All types</option>
              {TOOL_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          )}
          <select value={state} onChange={(e) => setState(e.target.value)} aria-label="State">
            <option value="">All states</option>
            {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        {error && <p className="tl-msg error">{error}</p>}
        {loading && <p role="status">Loading...</p>}
        {!loading && !error && visible.length === 0 && (
          <p>
            Nothing matches right now. You can{" "}
            <Link to="/rfq/create">send a request</Link> and verified owners will quote.
          </p>
        )}

        <div className="tl-grid">
          {visible.map((t) => {
            const photo = t.photos?.[0]?.path;
            return (
              <Link className="tl-tile" key={t.id} to={`/marketplace/tool/${t.id}`}>
                {photo && urls[photo] ? (
                  <img src={urls[photo]} alt={t.title} />
                ) : (
                  <div className="tl-noimg">No photo</div>
                )}
                <div className="tl-tile-body">
                  <h3>{t.title}</h3>
                  <div className="tl-meta">
                    {t.subcategory ? subcategoryLabel(t.category, t.subcategory) : categoryLabel(t.category)}{t.category === "moulds_dies" ? ` · ${toolTypeLabel(t.tool_type)}` : ""}
                    {t.state ? ` · ${t.city ? t.city + ", " : ""}${t.state}` : ""}
                  </div>
                  {t.listing_type === "lease" ? (
                    <div className="tl-meta"><strong>For lease</strong> · from {rupees(t.lease_monthly)} / month · deposit {rupees(t.lease_deposit)}</div>
                  ) : (
                    <div className="tl-meta"><strong>For sale</strong></div>
                  )}
                  <div className="tl-meta">
                    Condition {t.condition_grade || "-"}
                    {isTooling(t.category) ? ` · ${t.total_shots.toLocaleString("en-IN")} shots` : ""}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </DashboardLayout>
  );
}
