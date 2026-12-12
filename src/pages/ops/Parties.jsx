import { useEffect, useState } from "react";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import {
  CATEGORIES, PARTY_KINDS, PARTY_STATUSES, VERIFICATION,
  categoryLabel, partyKindLabel, clean,
} from "../../lib/opsInfo";
import { formatDate } from "../../lib/rfqInfo";
import "../../Styles/listings.css";

const EMPTY = {
  kind: "buyer", company_name: "", contact_person: "", email: "", phone: "", city: "", state: "",
  gstin: "", categories: [], status: "PROSPECT", verification: "unverified", verification_notes: "",
  source: "", last_touch: "", next_action: "", next_action_date: "", notes: "",
};
const TEXT = ["contact_person", "email", "phone", "city", "state", "gstin", "verification_notes", "source",
  "last_touch", "next_action", "next_action_date", "notes"];

export default function Parties() {
  const { staffRole } = useAuth();
  const canEdit = ["platform_admin", "operations"].includes(staffRole);
  const [rows, setRows] = useState([]);
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const [form, setForm] = useState(null);
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState({ type: "", text: "" });

  const load = async () => {
    const { data, error } = await supabase.from("parties").select("*").order("updated_at", { ascending: false });
    if (error) setMsg({ type: "error", text: "Could not load the list." });
    else setRows(data ?? []);
  };
  useEffect(() => { load(); }, []);

  const importSignups = async () => {
    setImporting(true); setMsg({ type: "", text: "" });
    const { data, error } = await supabase.rpc("import_parties_from_signups");
    setImporting(false);
    if (error) {
      console.error(error);
      setMsg({ type: "error", text: "Could not import the sign-ups." });
      return;
    }
    setMsg({ type: "success", text: `${data} companies from the website are in the list. Existing notes and statuses were kept.` });
    load();
  };

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggleCat = (c) =>
    set("categories", form.categories.includes(c) ? form.categories.filter((x) => x !== c) : [...form.categories, c]);

  const startEdit = (p) => {
    const f = { ...EMPTY };
    Object.keys(EMPTY).forEach((k) => { f[k] = p[k] ?? EMPTY[k]; });
    setForm(f); setEditId(p.id); setMsg({ type: "", text: "" });
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg({ type: "", text: "" });
    const row = { ...form, company_name: form.company_name.trim() };
    TEXT.forEach((k) => { row[k] = clean(row[k]); });
    const { error } = editId
      ? await supabase.from("parties").update(row).eq("id", editId)
      : await supabase.from("parties").insert(row);
    setBusy(false);
    if (error) {
      console.error(error);
      setMsg({ type: "error", text: "Could not save. Check the company name and the fields." });
      return;
    }
    setForm(null); setEditId(null);
    setMsg({ type: "success", text: "Saved." });
    load();
  };

  const shown = rows.filter((p) =>
    (!kind || p.kind === kind) &&
    (!q || `${p.company_name} ${p.city ?? ""} ${p.contact_person ?? ""}`.toLowerCase().includes(q.toLowerCase())));

  return (
    <DashboardLayout>
      <div className="tl-page">
        <div className="tl-head">
          <h1>Buyers &amp; suppliers</h1>
          {canEdit && !form && (
            <div className="tl-actions">
              <button className="tl-btn secondary" disabled={importing} onClick={importSignups}>
                {importing ? "Importing..." : "Import website sign-ups"}
              </button>
              <button className="tl-btn" onClick={() => { setForm({ ...EMPTY }); setEditId(null); }}>+ Add</button>
            </div>
          )}
        </div>
        {msg.text && <p className={`tl-msg ${msg.type}`}>{msg.text}</p>}

        {form && (
          <form className="tl-form" onSubmit={save}>
            <div className="tl-two">
              <label>Type
                <select value={form.kind} onChange={(e) => set("kind", e.target.value)}>
                  {PARTY_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select>
              </label>
              <label>Company name
                <input required minLength={2} maxLength={200} value={form.company_name} onChange={(e) => set("company_name", e.target.value)} />
              </label>
              <label>Contact person<input maxLength={150} value={form.contact_person} onChange={(e) => set("contact_person", e.target.value)} /></label>
              <label>Email<input type="email" maxLength={200} value={form.email} onChange={(e) => set("email", e.target.value)} /></label>
              <label>Phone<input maxLength={40} value={form.phone} onChange={(e) => set("phone", e.target.value)} /></label>
              <label>GSTIN<input maxLength={20} value={form.gstin} onChange={(e) => set("gstin", e.target.value)} /></label>
              <label>City<input maxLength={100} value={form.city} onChange={(e) => set("city", e.target.value)} /></label>
              <label>State<input maxLength={100} value={form.state} onChange={(e) => set("state", e.target.value)} /></label>
              <label>Status
                <select value={form.status} onChange={(e) => set("status", e.target.value)}>
                  {Object.entries(PARTY_STATUSES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label>Verification
                <select value={form.verification} onChange={(e) => set("verification", e.target.value)}>
                  {Object.entries(VERIFICATION).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label>Source<input maxLength={100} placeholder="Referral, LinkedIn, trade fair..." value={form.source} onChange={(e) => set("source", e.target.value)} /></label>
              <label>Last contacted<input type="date" value={form.last_touch} onChange={(e) => set("last_touch", e.target.value)} /></label>
              <label>Next step<input maxLength={300} value={form.next_action} onChange={(e) => set("next_action", e.target.value)} /></label>
              <label>Next step date<input type="date" value={form.next_action_date} onChange={(e) => set("next_action_date", e.target.value)} /></label>
            </div>
            <fieldset>
              <legend>Categories</legend>
              {CATEGORIES.map((c) => (
                <label key={c.value} style={{ display: "flex", gap: 8, fontWeight: 400 }}>
                  <input type="checkbox" checked={form.categories.includes(c.value)} onChange={() => toggleCat(c.value)} />
                  {c.label}
                </label>
              ))}
            </fieldset>
            <label>What did you check to verify them?
              <textarea rows={2} maxLength={2000} value={form.verification_notes} onChange={(e) => set("verification_notes", e.target.value)} />
            </label>
            <label>Notes<textarea rows={3} maxLength={4000} value={form.notes} onChange={(e) => set("notes", e.target.value)} /></label>
            <div className="tl-actions">
              <button className="tl-btn" disabled={busy}>{busy ? "Saving..." : "Save"}</button>
              <button type="button" className="tl-btn secondary" onClick={() => { setForm(null); setEditId(null); }}>Cancel</button>
            </div>
          </form>
        )}

        {!form && (
          <>
            <div className="tl-filters">
              <input placeholder="Search name, city, contact" value={q} onChange={(e) => setQ(e.target.value)} />
              <select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="">All types</option>
                {PARTY_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </div>
            {shown.length === 0 && <p>Nobody here yet.</p>}
            <div className="tl-list">
              {shown.map((p) => (
                <div key={p.id} className="tl-card">
                  <div>
                    <span className="tl-chip">{partyKindLabel(p.kind)}</span>{" "}
                    <span className="tl-chip">{PARTY_STATUSES[p.status]}</span>{" "}
                    <span className={`tl-chip ${p.verification === "verified" ? "COMPLETED" : ""}`}>{VERIFICATION[p.verification]}</span>
                    {p.user_id && <> <span className="tl-chip">Has an account</span></>}
                  </div>
                  <h3>{p.company_name}</h3>
                  <div className="tl-meta">
                    {[p.contact_person, p.phone, p.email, [p.city, p.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
                  </div>
                  {p.categories?.length > 0 && <div className="tl-meta">{p.categories.map(categoryLabel).join(", ")}</div>}
                  {p.next_action && (
                    <div className="tl-meta">Next: {p.next_action}{p.next_action_date ? ` (${formatDate(p.next_action_date)})` : ""}</div>
                  )}
                  {canEdit && (
                    <div className="tl-actions"><button className="tl-btn secondary" onClick={() => startEdit(p)}>Edit</button></div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
