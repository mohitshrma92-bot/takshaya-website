import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import { QUOTE_STATUSES, REQ_STATUSES, categoryLabel, clean, num } from "../../lib/opsInfo";
import { formatDate, rupees } from "../../lib/rfqInfo";
import "../../Styles/listings.css";

const BLANK_QUOTE = { amount: "", taxes_note: "", lead_time_days: "", payment_terms: "", warranty: "", freight: "", exceptions: "", valid_until: "" };

export default function RequirementDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { staffRole } = useAuth();
  const canEdit = ["platform_admin", "operations"].includes(staffRole);

  const [req, setReq] = useState(null);
  const [quotes, setQuotes] = useState([]);
  const [notes, setNotes] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [newSupplier, setNewSupplier] = useState("");
  const [note, setNote] = useState("");
  const [qForm, setQForm] = useState(null); // { id, ...fields }
  const [deal, setDeal] = useState(null);
  const [msg, setMsg] = useState({ type: "", text: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [r, q, n, s] = await Promise.all([
      supabase.from("requirements").select("*, buyer:parties!requirements_buyer_party_id_fkey(id, company_name, contact_person, phone, email)").eq("id", id).single(),
      supabase.from("supplier_quotes").select("*, supplier:parties!supplier_quotes_supplier_party_id_fkey(company_name, verification)").eq("requirement_id", id),
      supabase.from("activity").select("*").eq("entity", "requirement").eq("entity_id", id).order("created_at", { ascending: false }),
      supabase.from("parties").select("id, company_name").in("kind", ["supplier", "both", "service_partner"]).order("company_name"),
    ]);
    if (r.error) { setMsg({ type: "error", text: "Could not load this requirement." }); return; }
    setReq(r.data); setQuotes(q.data ?? []); setNotes(n.data ?? []); setSuppliers(s.data ?? []);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn, okText) => {
    setBusy(true); setMsg({ type: "", text: "" });
    const { error } = await fn();
    setBusy(false);
    if (error) { console.error(error); setMsg({ type: "error", text: error.message?.length < 160 ? error.message : "That did not work." }); return false; }
    if (okText) setMsg({ type: "success", text: okText });
    await load();
    return true;
  };

  const setStatus = (status) => run(() => supabase.from("requirements").update({ status }).eq("id", id));
  const addNote = async (e) => {
    e.preventDefault();
    if (await run(() => supabase.from("activity").insert({ entity: "requirement", entity_id: id, note: note.trim() }))) setNote("");
  };
  const requestQuote = async (e) => {
    e.preventDefault();
    if (await run(() => supabase.from("supplier_quotes").insert({ requirement_id: id, supplier_party_id: newSupplier }), "Quote requested."))
      setNewSupplier("");
  };
  const saveQuote = async (e) => {
    e.preventDefault();
    const row = {
      amount: num(qForm.amount), taxes_note: clean(qForm.taxes_note), lead_time_days: num(qForm.lead_time_days),
      payment_terms: clean(qForm.payment_terms), warranty: clean(qForm.warranty), freight: clean(qForm.freight),
      exceptions: clean(qForm.exceptions), valid_until: clean(qForm.valid_until),
      status: "RECEIVED", received_on: new Date().toISOString().slice(0, 10),
    };
    if (await run(() => supabase.from("supplier_quotes").update(row).eq("id", qForm.id), "Quote saved.")) {
      setQForm(null);
      if (["NEW", "CLARIFYING", "SOURCING"].includes(req.status)) setStatus("QUOTED");
    }
  };
  const setQuoteStatus = (qid, status) => run(() => supabase.from("supplier_quotes").update({ status }).eq("id", qid));
  const createOrder = async (e) => {
    e.preventDefault();
    const { data, error } = await supabase.rpc("create_order_from_quote", {
      p_quote_id: deal.quote_id, p_buyer_fee_pct: num(deal.buyerFee) ?? 2.5,
      p_supplier_fee_pct: num(deal.supplierFee) ?? 2.5, p_gst_rate: num(deal.gst) ?? 18,
      p_freight: num(deal.freight) ?? 0, p_direct_costs: num(deal.costs) ?? 0, p_po: clean(deal.po),
    });
    if (error) { console.error(error); setMsg({ type: "error", text: error.message?.length < 160 ? error.message : "Could not create the order." }); return; }
    navigate(`/ops/orders/${data}`);
  };

  if (!req) return <DashboardLayout><div className="tl-page">{msg.text ? <p className="tl-msg error">{msg.text}</p> : <p role="status">Loading...</p>}</div></DashboardLayout>;

  const open = !["ORDERED", "LOST", "CANCELLED"].includes(req.status);
  const used = new Set(quotes.map((q) => q.supplier_party_id));
  const priced = quotes.filter((q) => q.amount != null).sort((a, b) => a.amount - b.amount);
  const waiting = quotes.filter((q) => q.amount == null);
  const lowest = priced[0]?.amount;

  return (
    <DashboardLayout>
      <div className="tl-page">
        <Link to="/ops/requirements">← Requirements</Link>
        <div className="tl-head">
          <h1>{req.title}</h1>
          <span className="tl-chip">{REQ_STATUSES[req.status]}</span>
        </div>
        <div className="tl-meta">
          {req.req_no} · {categoryLabel(req.category)} · Buyer: {req.buyer?.company_name}
          {req.buyer?.contact_person ? ` (${req.buyer.contact_person}${req.buyer.phone ? `, ${req.buyer.phone}` : ""})` : ""}
        </div>
        <div className="tl-meta">Qty {req.quantity || "—"} · Deliver to {req.delivery_location || "—"} · Needed by {formatDate(req.needed_by)}</div>
        {req.specification && <p style={{ whiteSpace: "pre-wrap" }}>{req.specification}</p>}
        {msg.text && <p className={`tl-msg ${msg.type}`}>{msg.text}</p>}

        {canEdit && open && (
          <div className="tl-actions">
            {Object.entries(REQ_STATUSES).filter(([k]) => k !== "ORDERED" && k !== req.status).map(([k, l]) => (
              <button key={k} className={`tl-btn secondary${k === "LOST" || k === "CANCELLED" ? " danger" : ""}`} disabled={busy}
                onClick={() => {
                  if (k === "LOST") {
                    const reason = window.prompt("Why was it lost?");
                    if (reason === null) return;
                    run(() => supabase.from("requirements").update({ status: k, lost_reason: clean(reason) }).eq("id", id));
                  } else setStatus(k);
                }}>
                Mark {l.toLowerCase()}
              </button>
            ))}
          </div>
        )}

        <h2>Supplier quotes</h2>
        {canEdit && open && (
          <form className="tl-filters" onSubmit={requestQuote}>
            <select required value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)}>
              <option value="">Ask a supplier for a quote...</option>
              {suppliers.filter((s) => !used.has(s.id)).map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}
            </select>
            <button className="tl-btn" disabled={busy || !newSupplier}>Add</button>
          </form>
        )}
        {quotes.length === 0 && <p>No suppliers asked yet.</p>}

        {priced.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", background: "#fff" }}>
              <thead>
                <tr>{["Supplier", "Price", "Lead time", "Payment", "Warranty", "Freight", "Exceptions", "Valid until", "Status", ""].map((h) => (
                  <th key={h} style={{ textAlign: "left", padding: 8, borderBottom: "2px solid #e2e8f0", fontSize: 13 }}>{h}</th>))}</tr>
              </thead>
              <tbody>
                {priced.map((q) => (
                  <tr key={q.id} style={{ borderBottom: "1px solid #e2e8f0", verticalAlign: "top" }}>
                    <td style={{ padding: 8 }}><strong>{q.supplier?.company_name}</strong></td>
                    <td style={{ padding: 8 }}>
                      {rupees(q.amount)}{q.amount === lowest && priced.length > 1 && <div className="tl-hint">Lowest</div>}
                      {q.taxes_note && <div className="tl-hint">{q.taxes_note}</div>}
                    </td>
                    <td style={{ padding: 8 }}>{q.lead_time_days != null ? `${q.lead_time_days} days` : "—"}</td>
                    <td style={{ padding: 8 }}>{q.payment_terms || "—"}</td>
                    <td style={{ padding: 8 }}>{q.warranty || "—"}</td>
                    <td style={{ padding: 8 }}>{q.freight || "—"}</td>
                    <td style={{ padding: 8 }}>{q.exceptions || "—"}</td>
                    <td style={{ padding: 8 }}>{formatDate(q.valid_until)}</td>
                    <td style={{ padding: 8 }}><span className="tl-chip">{QUOTE_STATUSES[q.status]}</span></td>
                    <td style={{ padding: 8 }}>
                      {canEdit && open && (
                        <div className="tl-actions">
                          {q.status === "RECEIVED" && <button className="tl-btn secondary" onClick={() => setQuoteStatus(q.id, "SHORTLISTED")}>Shortlist</button>}
                          {["RECEIVED", "SHORTLISTED"].includes(q.status) && <button className="tl-btn" onClick={() => setQuoteStatus(q.id, "SELECTED")}>Select</button>}
                          {q.status === "SELECTED" && (
                            <button className="tl-btn" onClick={() => setDeal({ quote_id: q.id, base: q.amount, buyerFee: "2.5", supplierFee: "2.5", gst: "18", freight: "", costs: "", po: "" })}>Create order</button>
                          )}
                          {q.status !== "REJECTED" && q.status !== "SELECTED" && <button className="tl-btn secondary" onClick={() => setQuoteStatus(q.id, "REJECTED")}>Not selected</button>}
                          {q.status === "SELECTED" && <button className="tl-btn secondary" onClick={() => setQuoteStatus(q.id, "SHORTLISTED")}>Unselect</button>}
                          <button className="tl-btn secondary" onClick={() => setQForm({ id: q.id, ...Object.fromEntries(Object.keys(BLANK_QUOTE).map((k) => [k, q[k] ?? ""])) })}>Edit</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {waiting.map((q) => (
          <div key={q.id} className="tl-subcard" style={{ marginTop: 10 }}>
            <strong>{q.supplier?.company_name}</strong>
            <span className="tl-meta">{QUOTE_STATUSES[q.status]} · asked {formatDate(q.requested_on)}</span>
            {canEdit && open && (
              <div className="tl-actions">
                <button className="tl-btn" onClick={() => setQForm({ id: q.id, ...BLANK_QUOTE })}>Enter their quote</button>
                {q.status === "REQUESTED" && <button className="tl-btn secondary" onClick={() => setQuoteStatus(q.id, "NO_RESPONSE")}>No response</button>}
              </div>
            )}
          </div>
        ))}

        {qForm && (
          <form className="tl-form" onSubmit={saveQuote} style={{ marginTop: 16 }}>
            <h2 style={{ margin: 0 }}>Supplier quote</h2>
            <div className="tl-two">
              <label>Price (₹)<input required type="number" min="1" step="0.01" value={qForm.amount} onChange={(e) => setQForm({ ...qForm, amount: e.target.value })} /></label>
              <label>Taxes<input maxLength={200} placeholder="e.g. GST extra" value={qForm.taxes_note} onChange={(e) => setQForm({ ...qForm, taxes_note: e.target.value })} /></label>
              <label>Lead time (days)<input type="number" min="0" max="1000" value={qForm.lead_time_days} onChange={(e) => setQForm({ ...qForm, lead_time_days: e.target.value })} /></label>
              <label>Valid until<input type="date" value={qForm.valid_until} onChange={(e) => setQForm({ ...qForm, valid_until: e.target.value })} /></label>
              <label>Payment terms<input maxLength={300} value={qForm.payment_terms} onChange={(e) => setQForm({ ...qForm, payment_terms: e.target.value })} /></label>
              <label>Warranty<input maxLength={300} value={qForm.warranty} onChange={(e) => setQForm({ ...qForm, warranty: e.target.value })} /></label>
              <label>Freight<input maxLength={300} value={qForm.freight} onChange={(e) => setQForm({ ...qForm, freight: e.target.value })} /></label>
              <label>Exceptions<input maxLength={1000} value={qForm.exceptions} onChange={(e) => setQForm({ ...qForm, exceptions: e.target.value })} /></label>
            </div>
            <div className="tl-actions">
              <button className="tl-btn" disabled={busy}>Save quote</button>
              <button type="button" className="tl-btn secondary" onClick={() => setQForm(null)}>Cancel</button>
            </div>
          </form>
        )}

        {deal && (
          <form className="tl-form" onSubmit={createOrder} style={{ marginTop: 16 }}>
            <h2 style={{ margin: 0 }}>Create order from the selected quote</h2>
            <p className="tl-hint">
              Takshaya buys from the supplier and sells to the buyer. The buyer is charged the quote plus the buyer fee,
              the supplier is paid the quote minus the supplier fee. GST and freight are added to the buyer's invoice.
            </p>
            <div className="tl-two">
              <label>Buyer fee (%)<input type="number" min="0" max="20" step="0.01" value={deal.buyerFee} onChange={(e) => setDeal({ ...deal, buyerFee: e.target.value })} /></label>
              <label>Supplier fee (%)<input type="number" min="0" max="20" step="0.01" value={deal.supplierFee} onChange={(e) => setDeal({ ...deal, supplierFee: e.target.value })} /></label>
              <label>GST (%)<input type="number" min="0" max="40" step="0.01" value={deal.gst} onChange={(e) => setDeal({ ...deal, gst: e.target.value })} /></label>
              <label>Freight to buyer (₹)<input type="number" min="0" step="0.01" value={deal.freight} onChange={(e) => setDeal({ ...deal, freight: e.target.value })} /></label>
              <label>Other direct costs (₹)<input type="number" min="0" step="0.01" value={deal.costs} onChange={(e) => setDeal({ ...deal, costs: e.target.value })} /></label>
              <label>Buyer PO number<input maxLength={100} value={deal.po} onChange={(e) => setDeal({ ...deal, po: e.target.value })} /></label>
            </div>
            {(() => {
              const base = Number(deal.base), b = num(deal.buyerFee) ?? 0, sp = num(deal.supplierFee) ?? 0;
              const price = base * (1 + b / 100), payout = base * (1 - sp / 100);
              return (
                <div className="tl-subcard">
                  <span>Supplier quote: <strong>{rupees(base)}</strong></span>
                  <span>Buyer is charged: <strong>{rupees(price)}</strong> + GST + freight</span>
                  <span>Supplier is paid: <strong>{rupees(payout)}</strong></span>
                  <span>Takshaya keeps: <strong>{rupees(price - payout)}</strong></span>
                </div>
              );
            })()}
            <div className="tl-actions">
              <button className="tl-btn">Create order</button>
              <button type="button" className="tl-btn secondary" onClick={() => setDeal(null)}>Cancel</button>
            </div>
          </form>
        )}

        <h2>Notes</h2>
        {canEdit && (
          <form className="tl-filters" onSubmit={addNote}>
            <input required maxLength={2000} placeholder="Add a note (call, clarification, decision)" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="tl-btn" disabled={busy}>Add note</button>
          </form>
        )}
        <ul className="tl-timeline">
          {notes.map((n) => <li key={n.id}>{n.note}<div className="tl-hint">{formatDate(n.created_at)}</div></li>)}
        </ul>
        {req.status === "LOST" && req.lost_reason && <p className="tl-meta">Lost because: {req.lost_reason}</p>}
      </div>
    </DashboardLayout>
  );
}
