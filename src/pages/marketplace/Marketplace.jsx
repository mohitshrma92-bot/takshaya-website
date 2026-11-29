import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { supabase } from "../../lib/supabaseClient";
import { getPhotoUrls } from "../../lib/toolFiles";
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
  const [type, setType] = useState("");
  const [state, setState] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const { data, error: err } = await supabase
        .from("marketplace_tools")
        .select("id, tool_code, tool_type, title, industry, city, state, condition_grade, total_shots, photos")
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
        (!type || t.tool_type === type) &&
        (!state || t.state === state) &&
        (!q || `${t.title} ${t.industry ?? ""} ${t.tool_code}`.toLowerCase().includes(q))
    );
  }, [tools, search, type, state]);

  return (
    <DashboardLayout>
      <div className="tl-page">
        <div className="tl-head">
          <h1>Marketplace</h1>
          <Link className="tl-btn" to="/rfq/create">Request a tool</Link>
        </div>

        <div className="tl-filters">
          <input
            placeholder="Search by name, industry or code"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search tools"
          />
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Tool type">
            <option value="">All types</option>
            {TOOL_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <select value={state} onChange={(e) => setState(e.target.value)} aria-label="State">
            <option value="">All states</option>
            {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        {error && <p className="tl-msg error">{error}</p>}
        {loading && <p role="status">Loading...</p>}
        {!loading && !error && visible.length === 0 && (
          <p>
            No tools match right now. You can{" "}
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
                    {toolTypeLabel(t.tool_type)}
                    {t.state ? ` · ${t.city ? t.city + ", " : ""}${t.state}` : ""}
                  </div>
                  <div className="tl-meta">
                    Condition {t.condition_grade || "-"} · {t.total_shots.toLocaleString("en-IN")} shots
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
