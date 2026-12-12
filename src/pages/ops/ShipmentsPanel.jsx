import { useCallback, useEffect, useState } from "react";

import { supabase } from "../../lib/supabaseClient";
import { MAX_FREIGHT_MARGIN, SHIPMENT_STATUSES, clean, num } from "../../lib/opsInfo";
import { formatDate, rupees } from "../../lib/rfqInfo";
import "../../Styles/listings.css";

const LEGS = { outbound: "To the buyer", return: "Back to the owner", other: "Other" };

const BLANK_SHIP = {
  provider: "", leg: "outbound", status: "PLANNED", booking_ref: "", lr_number: "", vehicle: "", tracking_url: "", pickup_address: "",
  delivery_address: "", pickup_date: "", delivered_on: "", quoted_cost: "", actual_cost: "", margin_pct: "0",
  transporter_paid_on: "", notes: "",
};

/*
 * The team's delivery panel, shared by managed orders (orderKey "order_id") and the
 * orders placed through the site (orderKey "site_order_id"). Costs and margin are shown
 * here only; buyers and sellers never see this panel.
 */
export default function ShipmentsPanel({ orderKey, orderId, canAdd, canEdit, onChanged }) {
  const [ships, setShips] = useState([]);
  const [sf, setSf] = useState(null);
  const [msg, setMsg] = useState({ type: "", text: "" });

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("shipments").select("*").eq(orderKey, orderId).order("created_at", { ascending: true });
    if (error) { console.error(error); setMsg({ type: "error", text: "Could not load the shipments." }); return; }
    setShips(data ?? []);
  }, [orderKey, orderId]);
  useEffect(() => { load(); }, [load]);

  const saveShipment = async (e) => {
    e.preventDefault();
    const row = {
      provider: sf.provider.trim(), leg: sf.leg, status: sf.status, booking_ref: clean(sf.booking_ref), lr_number: clean(sf.lr_number),
      vehicle: clean(sf.vehicle), tracking_url: clean(sf.tracking_url), pickup_address: clean(sf.pickup_address),
      delivery_address: clean(sf.delivery_address), pickup_date: clean(sf.pickup_date), delivered_on: clean(sf.delivered_on),
      quoted_cost: num(sf.quoted_cost), actual_cost: num(sf.actual_cost), margin_pct: num(sf.margin_pct) ?? 0,
      transporter_paid_on: clean(sf.transporter_paid_on), notes: clean(sf.notes),
    };
    const { error } = sf.id
      ? await supabase.from("shipments").update(row).eq("id", sf.id)
      : await supabase.from("shipments").insert({ ...row, [orderKey]: orderId });
    if (error) { console.error(error); setMsg({ type: "error", text: "Could not save the shipment. Check the costs and the tracking link." }); return; }
    setSf(null); setMsg({ type: "success", text: "Shipment saved." });
    await load();
    onChanged?.();
  };

  return (
    <>
        <h2>Delivery</h2>
        {msg.text && <p className={`tl-msg ${msg.type}`}>{msg.text}</p>}
        <p className="tl-hint">
          Delivery is arranged after the order is confirmed. The buyer is charged the actual cost
          (the quote until the real cost is known) plus a margin of up to {MAX_FREIGHT_MARGIN}%.
        </p>
        {ships.length === 0 && <p>No shipments yet.</p>}
        <div className="tl-list">
          {ships.map((sh) => (
            <div key={sh.id} className="tl-card">
              <div><span className="tl-chip">{SHIPMENT_STATUSES[sh.status]}</span> <span className="tl-chip">{LEGS[sh.leg] || "Delivery"}</span> <span className="tl-chip">{sh.provider}</span></div>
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

        {canAdd && !sf && (
          <div className="tl-actions" style={{ marginTop: 10 }}>
            <button type="button" className="tl-btn" onClick={() => setSf({ ...BLANK_SHIP })}>+ Add shipment</button>
          </div>
        )}

        {sf && (
          <form className="tl-form" onSubmit={saveShipment} style={{ marginTop: 12 }}>
            <div className="tl-two">
              <label>Transport partner<input required maxLength={100} placeholder="Porter, Wheelseye, own, other..." value={sf.provider} onChange={(e) => setSf({ ...sf, provider: e.target.value })} /></label>
              <label>Direction
                <select value={sf.leg} onChange={(e) => setSf({ ...sf, leg: e.target.value })}>
                  {Object.entries(LEGS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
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
    </>
  );
}
