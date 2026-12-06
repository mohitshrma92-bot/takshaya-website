import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { supabase } from "../../lib/supabaseClient";
import { CATEGORIES, REQ_OPEN, REQ_STATUSES, categoryLabel, clean } from "../../lib/opsInfo";
import { formatDate } from "../../lib/rfqInfo";
import "../../Styles/listings.css";

export function RequirementList() {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState("OPEN");
  const [error, setError] = useState("");

  useEffect(() => {
    supabase
      .from("requirements")
      .select("id, req_no, title, category, status, needed_by, created_at, buyer:parties!requirements_buyer_party_id_fkey(company_name)")
      .order("created_at", { ascending: false })
      .then(({ data, error: err }) => {
        if (err) { console.error(err); setError("Could not load requirements."); } else setRows(data ?? []);
      });
  }, []);

  const shown = rows.filter((r) => filter === "ALL" || (filter === "OPEN" ? REQ_OPEN.includes(r.status) : !REQ_OPEN.includes(r.status)));

  return (
    <DashboardLayout>
      <div className="tl-page">
        <div className="tl-head">
          <h1>Requirements</h1>
          <Link className="tl-btn" to="/ops/requirements/new">+ New requirement</Link>
        </div>
        <div className="rv-filters">
          {[["OPEN", "Open"], ["DONE", "Closed"], ["ALL", "All"]].map(([k, l]) => (
            <button key={k} type="button" className={filter === k ? "active" : ""} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
        {error && <p className="tl-msg error">{error}</p>}
        {shown.length === 0 && !error && <p>No requirements here yet.</p>}
        <div className="tl-list">
          {shown.map((r) => (
            <Link key={r.id} to={`/ops/requirements/${r.id}`} className="tl-card" style={{ textDecoration: "none", color: "inherit" }}>
              <div><span className="tl-chip">{REQ_STATUSES[r.status]}</span></div>
              <h3>{r.title}</h3>
              <div className="tl-meta">{r.req_no} · {categoryLabel(r.category)} · {r.buyer?.company_name}</div>
              <div className="tl-meta">Needed by {formatDate(r.needed_by)} · logged {formatDate(r.created_at)}</div>
            </Link>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}

export function RequirementNew() {
  const navigate = useNavigate();
  const [buyers, setBuyers] = useState([]);
  const [f, setF] = useState({
    buyer_party_id: "", category: "moulds_dies", title: "", specification: "",
    quantity: "", delivery_location: "", needed_by: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.from("parties").select("id, company_name").in("kind", ["buyer", "both"]).order("company_name")
      .then(({ data }) => setBuyers(data ?? []));
  }, []);

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    const row = { ...f };
    ["specification", "quantity", "delivery_location", "needed_by"].forEach((k) => { row[k] = clean(row[k]); });
    const { data, error: err } = await supabase.from("requirements").insert(row).select("id").single();
    setBusy(false);
    if (err) { console.error(err); setError("Could not save the requirement."); return; }
    navigate(`/ops/requirements/${data.id}`);
  };

  return (
    <DashboardLayout>
      <div className="tl-page">
        <h1>New requirement</h1>
        {buyers.length === 0 && (
          <p className="tl-note">Add the buyer first under <Link to="/ops/parties">Buyers &amp; suppliers</Link>.</p>
        )}
        {error && <p className="tl-msg error">{error}</p>}
        <form className="tl-form" onSubmit={submit}>
          <label>Buyer
            <select required value={f.buyer_party_id} onChange={(e) => set("buyer_party_id", e.target.value)}>
              <option value="">Choose...</option>
              {buyers.map((b) => <option key={b.id} value={b.id}>{b.company_name}</option>)}
            </select>
          </label>
          <label>Category
            <select value={f.category} onChange={(e) => set("category", e.target.value)}>
              {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
          <label>Title<input required minLength={3} maxLength={200} value={f.title} onChange={(e) => set("title", e.target.value)} /></label>
          <label>Specification<textarea rows={5} maxLength={6000} value={f.specification} onChange={(e) => set("specification", e.target.value)} /></label>
          <div className="tl-two">
            <label>Quantity<input maxLength={100} value={f.quantity} onChange={(e) => set("quantity", e.target.value)} /></label>
            <label>Delivery location<input maxLength={200} value={f.delivery_location} onChange={(e) => set("delivery_location", e.target.value)} /></label>
            <label>Needed by<input type="date" value={f.needed_by} onChange={(e) => set("needed_by", e.target.value)} /></label>
          </div>
          <div className="tl-actions"><button className="tl-btn" disabled={busy}>{busy ? "Saving..." : "Save requirement"}</button></div>
        </form>
      </div>
    </DashboardLayout>
  );
}
