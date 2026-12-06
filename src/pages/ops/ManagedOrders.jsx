import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import { MAX_FREIGHT_MARGIN, MORDER_STATUSES, SHIPMENT_STATUSES, clean, num } from "../../lib/opsInfo";
import { formatDate, rupees } from "../../lib/rfqInfo";
import "../../Styles/listings.css";

const BLANK_SHIP = {
  provider: "", status: "PLANNED", booking_ref: "", lr_number: "", vehicle: "", tracking_url: "", pickup_address: "",
  delivery_address: "", pickup_date: "", delivered_on: "", quoted_cost: "", actual_cost: "", margin_pct: "0",
  transporter_paid_on: "", notes: "",
};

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
  const [ships, setShips] = useState([]);
  const [sf, setSf] = useState(null);
  const [msg, setMsg] = useState({ type: "", text: "" });

  const load = useCallback(async () => {
    const [r, n, sh] = await Promise.all([
      supabase.from("managed_orders").select(SEL).eq("id", id).single(),
      supabase.from("activity").select("*").eq("entity", "order").eq("entity_id", id).order("created_at", { ascending: false }),
      supabase.from("shipments").select("*").eq("order_id", id).order("created_at", { ascending: true }),
    ]);
    if (r.error) { setMsg({ type: "error", text: "Could not load this order." }); return; }
    setO(r.data); setNotes(n.data ?? []); setShips(sh.data ?? []);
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

  const saveShipment = async (e) => {
    e.preventDefault();
    const row = {
      provider: sf.provider.trim(), status: sf.status, booking_ref: clean(sf.booking_ref), lr_number: clean(sf.lr_number),
      vehicle: clean(sf.vehicle), tracking_url: clean(sf.tracking_url), pickup_address: clean(sf.pickup_address),
      delivery_address: clean(sf.delivery_address), pickup_date: clean(sf.pickup_date), delivered_on: clean(sf.delivered_on),
      quoted_cost: num(sf.quoted_cost), actual_cost: num(sf.actual_cost), margin_pct: num(sf.margin_pct) ?? 0,
      transporter_paid_on: clean(sf.transporter_paid_on), notes: clean(sf.notes),
    };
    const { error } = sf.id
      ? await supabase.from("shipments").update(row).eq("id", sf.id)
      : await supabase.from("shipments").insert({ ...row, order_id: id });
    if (error) { console.error(error); setMsg({ type: "error", text: "Could not save the shipment. Check the costs and the tracking link." }); return; }
    setSf(null); setMsg({ type: "success", text: "Shipment saved." });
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

        <h2>Shipments</h2>
        <p className="tl-hint">
          Delivery is arranged after the order is confirmed. The buyer is charged the actual cost
          (the quote until the real cost is known) plus a margin of up to {MAX_FREIGHT_MARGIN}%.
        </p>
        {ships.length === 0 && <p>No shipments yet.</p>}
        <div className="tl-list">
          {ships.map((sh) => (
            <div key={sh.id} className="tl-card">
              <div><span className="tl-chip">{SHIPMENT_STATUSES[sh.status]}</span> <span className="tl-chip">{sh.provider}</span></div>
              <div className="tl-meta">
                {[sh.booking_ref && `Booking ${sh.booking_ref}`, sh.lr_number && `LR ${sh.lr_number}`, sh.vehicle].filter(Boolean).join(" · ")}
              </div>
              <div className="tl-meta">{sh.pickup_address || "—"} → {sh.delivery_address || "—"}</div>
              <div className="tl-meta">
                {sh.actual_cost != null ? `Actual cost ${rupees(sh.actual_cost)}` : `Quoted ${sh.quoted_cost != null ? rupees(sh.quoted_cost) : "—"} (actual not entered)`}
                {" · "}margin {sh.margin_pct}% · <strong>charged to buyer {sh.charged_amount != null ? rupees(sh.charged_amount) : "—"}</strong>
                {sh.transporter_paid_on ? ` · paid to transporter ${formatDate(sh.transporter_paid_on)}` : ""}
              </div>
              {sh.tracking_url && (
                <div className="tl-meta"><a href={sh.tracking_url} target="_blank" rel="noopener noreferrer">Track shipment</a></div>
              )}
              {canEdit && (
                <div className="tl-actions">
                  <button type="button" className="tl-btn secondary" onClick={() => setSf({ ...BLANK_SHIP, ...Object.fromEntries(Object.keys(BLANK_SHIP).map((k) => [k, sh[k] ?? ""])), id: sh.id })}>Edit</button>
                </div>
              )}
            </div>
          ))}
        </div>

        {["platform_admin", "operations"].includes(staffRole) && !sf && (
          <div className="tl-actions" style={{ marginTop: 10 }}>
            <button type="button" className="tl-btn" onClick={() => setSf({ ...BLANK_SHIP })}>+ Add shipment</button>
          </div>
        )}

        {sf && (
          <form className="tl-form" onSubmit={saveShipment} style={{ marginTop: 12 }}>
            <div className="tl-two">
              <label>Transport partner<input required maxLength={100} placeholder="Porter, Wheelseye, own, other..." value={sf.provider} onChange={(e) => setSf({ ...sf, provider: e.target.value })} /></label>
              <label>Status
                <select value={sf.status} onChange={(e) => setSf({ ...sf, status: e.target.value })}>
                  {Object.entries(SHIPMENT_STATUSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label>Booking reference<input maxLength={100} value={sf.booking_ref} onChange={(e) => setSf({ ...sf, booking_ref: e.target.value })} /></label>
              <label>LR number<input maxLength={100} value={sf.lr_number} onChange={(e) => setSf({ ...sf, lr_number: e.target.value })} /></label>
              <label>Vehicle<input maxLength={100} value={sf.vehicle} onChange={(e) => setSf({ ...sf, vehicle: e.target.value })} /></label>
              <label>Tracking link<input type="url" maxLength={500} placeholder="https://" value={sf.tracking_url} onChange={(e) => setSf({ ...sf, tracking_url: e.target.value })} /></label>
              <label>Pickup address<input maxLength={500} value={sf.pickup_address} onChange={(e) => setSf({ ...sf, pickup_address: e.target.value })} /></label>
              <label>Delivery address<input maxLength={500} value={sf.delivery_address} onChange={(e) => setSf({ ...sf, delivery_address: e.target.value })} /></label>
              <label>Pickup date<input type="date" value={sf.pickup_date} onChange={(e) => setSf({ ...sf, pickup_date: e.target.value })} /></label>
              <label>Delivered on<input type="date" value={sf.delivered_on} onChange={(e) => setSf({ ...sf, delivered_on: e.target.value })} /></label>
              <label>Quoted cost (₹)<input type="number" min="0" step="0.01" value={sf.quoted_cost} onChange={(e) => setSf({ ...sf, quoted_cost: e.target.value })} /></label>
              <label>Actual cost (₹)<input type="number" min="0" step="0.01" value={sf.actual_cost} onChange={(e) => setSf({ ...sf, actual_cost: e.target.value })} /></label>
              <label>Margin on freight (%)<input type="number" min="0" max={MAX_FREIGHT_MARGIN} step="0.01" value={sf.margin_pct} onChange={(e) => setSf({ ...sf, margin_pct: e.target.value })} /><span className="tl-hint">0 to {MAX_FREIGHT_MARGIN}</span></label>
              <label>Paid to transporter on<input type="date" value={sf.transporter_paid_on} onChange={(e) => setSf({ ...sf, transporter_paid_on: e.target.value })} /></label>
            </div>
            {(() => {
              const cost = num(sf.actual_cost) ?? num(sf.quoted_cost);
              const m = Math.min(Math.max(num(sf.margin_pct) ?? 0, 0), MAX_FREIGHT_MARGIN);
              return cost == null ? null : (
                <div className="tl-subcard">
                  <span>Cost: <strong>{rupees(cost)}</strong> · Charged to buyer: <strong>{rupees(cost * (1 + m / 100))}</strong> · Margin: <strong>{rupees(cost * m / 100)}</strong></span>
                </div>
              );
            })()}
            <label>Notes<textarea rows={2} maxLength={2000} value={sf.notes} onChange={(e) => setSf({ ...sf, notes: e.target.value })} /></label>
            <div className="tl-actions">
              <button className="tl-btn">Save shipment</button>
              <button type="button" className="tl-btn secondary" onClick={() => setSf(null)}>Cancel</button>
            </div>
          </form>
        )}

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
