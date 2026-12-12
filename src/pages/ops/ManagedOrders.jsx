import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import { MORDER_STATUSES, clean, num } from "../../lib/opsInfo";
import ShipmentsPanel from "./ShipmentsPanel";
import { formatDate, rupees } from "../../lib/rfqInfo";
import "../../Styles/listings.css";


const SEL = "*, buyer:parties!managed_orders_buyer_party_id_fkey(company_name), supplier:parties!managed_orders_supplier_party_id_fkey(company_name)";

export function ManagedOrderList() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    supabase.from("managed_orders").select(SEL).order("created_at", { ascending: false })
      .then(({ data, error: err }) => { if (err) { console.error(err); setError("Could not load orders."); } else setRows(data ?? []); });
  }, []);
  return (
    <DashboardLayout>
      <div className="tl-page">
        <h1>Managed orders</h1>
        {error && <p className="tl-msg error">{error}</p>}
        {rows.length === 0 && !error && <p>No orders yet. Create one from a requirement once a quote is selected.</p>}
        <div className="tl-list">
          {rows.map((o) => (
            <Link key={o.id} to={`/ops/orders/${o.id}`} className="tl-card" style={{ textDecoration: "none", color: "inherit" }}>
              <div><span className="tl-chip">{MORDER_STATUSES[o.status]}</span></div>
              <h3>{o.order_no} · {o.description || "Order"}</h3>
              <div className="tl-meta">{o.buyer?.company_name} ⇄ {o.supplier?.company_name}</div>
              <div className="tl-meta">Value {rupees(o.gmv)} · our revenue {rupees(o.commission_revenue + o.service_revenue + o.product_margin)} · contribution {rupees(o.contribution)}</div>
            </Link>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}

export function ManagedOrderDetail() {
  const { id } = useParams();
  const { staffRole } = useAuth();
  const canEdit = ["platform_admin", "operations", "finance"].includes(staffRole);
  const [o, setO] = useState(null);
  const [f, setF] = useState(null);
  const [notes, setNotes] = useState([]);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState({ type: "", text: "" });

  const load = useCallback(async () => {
    const [r, n] = await Promise.all([
      supabase.from("managed_orders").select(SEL).eq("id", id).single(),
      supabase.from("activity").select("*").eq("entity", "order").eq("entity_id", id).order("created_at", { ascending: false }),
    ]);
    if (r.error) { setMsg({ type: "error", text: "Could not load this order." }); return; }
    setO(r.data); setNotes(n.data ?? []);
    const d = r.data;
    setF({
      status: d.status, invoice_no: d.invoice_no ?? "", invoice_date: d.invoice_date ?? "", collect_due: d.collect_due ?? "",
      collected_on: d.collected_on ?? "", supplier_paid_on: d.supplier_paid_on ?? "", delivered_on: d.delivered_on ?? "",
      buyer_fee_pct: d.buyer_fee_pct, supplier_fee_pct: d.supplier_fee_pct, gst_rate: d.gst_rate,
      freight_amount: d.freight_amount, supplier_invoice_no: d.supplier_invoice_no ?? "",
      supplier_invoice_date: d.supplier_invoice_date ?? "",
      commission_revenue: d.commission_revenue, service_revenue: d.service_revenue, product_margin: d.product_margin,
      direct_costs: d.direct_costs, notes: d.notes ?? "",
    });
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    const row = {
      status: f.status, invoice_no: clean(f.invoice_no), invoice_date: clean(f.invoice_date), collect_due: clean(f.collect_due),
      collected_on: clean(f.collected_on), supplier_paid_on: clean(f.supplier_paid_on), delivered_on: clean(f.delivered_on),
      direct_costs: num(f.direct_costs) ?? 0, notes: clean(f.notes),
    };
    if (priced) {
      Object.assign(row, {
        buyer_fee_pct: num(f.buyer_fee_pct) ?? 2.5, supplier_fee_pct: num(f.supplier_fee_pct) ?? 2.5,
        gst_rate: num(f.gst_rate) ?? 18,
        supplier_invoice_no: clean(f.supplier_invoice_no), supplier_invoice_date: clean(f.supplier_invoice_date),
      });
    } else {
      Object.assign(row, {
        commission_revenue: num(f.commission_revenue) ?? 0, service_revenue: num(f.service_revenue) ?? 0,
        product_margin: num(f.product_margin) ?? 0,
      });
    }
    const { error } = await supabase.from("managed_orders").update(row).eq("id", id);
    if (error) { console.error(error); setMsg({ type: "error", text: "Could not save." }); return; }
    setMsg({ type: "success", text: "Saved." });
    load();
  };

  const addNote = async (e) => {
    e.preventDefault();
    const { error } = await supabase.from("activity").insert({ entity: "order", entity_id: id, note: note.trim() });
    if (error) { setMsg({ type: "error", text: "Could not add the note." }); return; }
    setNote(""); load();
  };

  if (!o || !f) return <DashboardLayout><div className="tl-page">{msg.text ? <p className="tl-msg error">{msg.text}</p> : <p role="status">Loading...</p>}</div></DashboardLayout>;

  const priced = o.base_amount != null;
  const base = Number(o.base_amount ?? 0);
  const buyerPrice = priced ? base * (1 + (num(f.buyer_fee_pct) ?? 0) / 100) : o.gmv;
  const payout = priced ? base * (1 - (num(f.supplier_fee_pct) ?? 0) / 100) : null;
  const buyerTotal = priced ? buyerPrice * (1 + (num(f.gst_rate) ?? 0) / 100) + (num(f.freight_amount) ?? 0) : null;
  const revenue = priced ? buyerPrice - payout : (num(f.commission_revenue) ?? 0) + (num(f.service_revenue) ?? 0) + (num(f.product_margin) ?? 0);
  const contribution = revenue - (num(f.direct_costs) ?? 0);

  return (
    <DashboardLayout>
      <div className="tl-page">
        <Link to="/ops/orders">← Orders</Link>
        <div className="tl-head"><h1>{o.order_no}</h1><span className="tl-chip">{MORDER_STATUSES[o.status]}</span></div>
        <div className="tl-meta">{o.description}</div>
        <div className="tl-meta">Buyer: {o.buyer?.company_name} · Supplier: {o.supplier?.company_name} · Model: {o.model} · PO {o.po_number || "—"}</div>
        {o.requirement_id && <p><Link to={`/ops/requirements/${o.requirement_id}`}>View the requirement and quotes</Link></p>}

        <div className="tl-grid">
          <div className="tl-card"><div className="tl-meta">{priced ? "Buyer price (before GST)" : "Order value (not our revenue)"}</div><div className="tl-money">{rupees(buyerPrice)}</div></div>
          {priced && <div className="tl-card"><div className="tl-meta">Supplier is paid</div><div className="tl-money">{rupees(payout)}</div></div>}
          {priced && <div className="tl-card"><div className="tl-meta">Buyer invoice total (GST + freight)</div><div className="tl-money">{rupees(buyerTotal)}</div></div>}
          <div className="tl-card"><div className="tl-meta">Our revenue</div><div className="tl-money">{rupees(revenue)}</div></div>
          <div className="tl-card"><div className="tl-meta">Contribution</div><div className="tl-money">{rupees(contribution)}</div></div>
        </div>

        {msg.text && <p className={`tl-msg ${msg.type}`}>{msg.text}</p>}

        <form className="tl-form" onSubmit={save} style={{ marginTop: 20 }}>
          <label>Status
            <select disabled={!canEdit} value={f.status} onChange={(e) => set("status", e.target.value)}>
              {Object.entries(MORDER_STATUSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          {priced && (
            <fieldset disabled={!canEdit}>
              <legend>Pricing (supplier quote {rupees(base)})</legend>
              <div className="tl-two">
                <label>Buyer fee (%)<input type="number" min="0" max="20" step="0.01" value={f.buyer_fee_pct} onChange={(e) => set("buyer_fee_pct", e.target.value)} /></label>
                <label>Supplier fee (%)<input type="number" min="0" max="20" step="0.01" value={f.supplier_fee_pct} onChange={(e) => set("supplier_fee_pct", e.target.value)} /></label>
                <label>GST (%)<input type="number" min="0" max="40" step="0.01" value={f.gst_rate} onChange={(e) => set("gst_rate", e.target.value)} /></label>
                <label>Freight charged to buyer (₹)<input type="number" value={f.freight_amount} readOnly title="Comes from the shipments below" /><span className="tl-hint">Worked out from the shipments below.</span></label>
                <label>Supplier invoice number<input maxLength={100} value={f.supplier_invoice_no} onChange={(e) => set("supplier_invoice_no", e.target.value)} /></label>
                <label>Supplier invoice date<input type="date" value={f.supplier_invoice_date} onChange={(e) => set("supplier_invoice_date", e.target.value)} /></label>
              </div>
            </fieldset>
          )}
          <fieldset disabled={!canEdit}>
            <legend>{priced ? "Other direct costs (₹)" : "Revenue and costs (₹)"}</legend>
            <div className="tl-two">
              {!priced && <><label>Commission<input type="number" min="0" step="0.01" value={f.commission_revenue} onChange={(e) => set("commission_revenue", e.target.value)} /></label>
              <label>Service fee<input type="number" min="0" step="0.01" value={f.service_revenue} onChange={(e) => set("service_revenue", e.target.value)} /></label>
              <label>Product margin<input type="number" min="0" step="0.01" value={f.product_margin} onChange={(e) => set("product_margin", e.target.value)} /></label></>}
              <label>Direct costs<input type="number" min="0" step="0.01" value={f.direct_costs} onChange={(e) => set("direct_costs", e.target.value)} /></label>
            </div>
          </fieldset>
          <fieldset disabled={!canEdit}>
            <legend>Invoice and collection</legend>
            <div className="tl-two">
              <label>Invoice number<input maxLength={100} value={f.invoice_no} onChange={(e) => set("invoice_no", e.target.value)} /></label>
              <label>Invoice date<input type="date" value={f.invoice_date} onChange={(e) => set("invoice_date", e.target.value)} /></label>
              <label>Collect by<input type="date" value={f.collect_due} onChange={(e) => set("collect_due", e.target.value)} /></label>
              <label>Collected on<input type="date" value={f.collected_on} onChange={(e) => set("collected_on", e.target.value)} /></label>
              <label>Supplier paid on<input type="date" value={f.supplier_paid_on} onChange={(e) => set("supplier_paid_on", e.target.value)} /></label>
              <label>Delivered on<input type="date" value={f.delivered_on} onChange={(e) => set("delivered_on", e.target.value)} /></label>
            </div>
          </fieldset>
          <label>Notes<textarea rows={3} maxLength={4000} disabled={!canEdit} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></label>
          {canEdit && <div className="tl-actions"><button className="tl-btn">Save changes</button></div>}
        </form>

        <ShipmentsPanel orderKey="order_id" orderId={id} canAdd={["platform_admin", "operations"].includes(staffRole)} canEdit={canEdit} onChanged={load} />

        <h2>Activity</h2>
        {["platform_admin", "operations"].includes(staffRole) && (
          <form className="tl-filters" onSubmit={addNote}>
            <input required maxLength={2000} placeholder="Add a note" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="tl-btn">Add note</button>
          </form>
        )}
        <ul className="tl-timeline">{notes.map((n) => <li key={n.id}>{n.note}<div className="tl-hint">{formatDate(n.created_at)}</div></li>)}</ul>
      </div>
    </DashboardLayout>
  );
}
