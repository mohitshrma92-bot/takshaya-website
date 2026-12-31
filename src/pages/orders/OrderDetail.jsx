import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import {
  getInspectionPhotoUrls,
  uploadInspectionPhoto,
  validateInspectionPhoto,
} from "../../lib/inspectionFiles";
import {
  INSPECTION_CHECKS,
  MILESTONE_LABELS,
  orderStatusLabel,
  DEAL_LABELS,
  PAYMENT_STATUS_LABELS,
  gradeLabel,
} from "../../lib/orderInfo";
import { formatDate, rupees } from "../../lib/rfqInfo";
import ShipmentsPanel from "../ops/ShipmentsPanel";
import BillPanel from "./BillPanel";
import SellerDocs from "./SellerDocs";
import { SHIPMENT_STATUSES } from "../../lib/opsInfo";
import "../../Styles/listings.css";

const stamp = (v) => (v ? new Date(v).toLocaleString("en-IN") : "");

/* ---------- inspection form (owner records condition) ---------- */

function InspectionForm({ stage, busy, onSubmit }) {
  const [grade, setGrade] = useState("A");
  const [checks, setChecks] = useState(
    Object.fromEntries(INSPECTION_CHECKS.map((c) => [c.key, true]))
  );
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState([]);
  const [error, setError] = useState("");

  function pick(e) {
    const chosen = Array.from(e.target.files || []);
    const problem = chosen.map(validateInspectionPhoto).find(Boolean);
    if (problem) return setError(problem);
    if (chosen.length > 8) return setError("Up to 8 photos.");
    setError("");
    setFiles(chosen);
  }

  async function submit() {
    if (files.length === 0) return setError("Add at least one photo of the tool.");
    if (grade !== "A" && !notes.trim()) return setError("Add a note explaining the condition.");
    setError("");
    try {
      const paths = [];
      for (const f of files) paths.push(await uploadInspectionPhoto(f));
      await onSubmit({ grade, checks, notes, paths });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="tl-form">
      <h4>{stage === "handover" ? "Hand-over inspection" : "Return inspection"}</h4>
      <p className="tl-hint">
        {stage === "handover"
          ? "Record the tool's condition before it leaves you. This is the reference for the return."
          : "Record the tool's condition now that it is back. A worse grade than at hand-over goes to Takshaya for review."}
      </p>
      <label>
        Condition grade
        <select value={grade} onChange={(e) => setGrade(e.target.value)}>
          {["A", "B", "C"].map((g) => <option key={g} value={g}>{gradeLabel(g)}</option>)}
        </select>
      </label>
      <fieldset>
        <legend>Checks (untick anything that is not right)</legend>
        {INSPECTION_CHECKS.map((c) => (
          <label key={c.key} style={{ fontWeight: 400, display: "flex", gap: 8 }}>
            <input type="checkbox" checked={checks[c.key]} onChange={(e) => setChecks((s) => ({ ...s, [c.key]: e.target.checked }))} />
            {c.label}
          </label>
        ))}
      </fieldset>
      <label>
        Notes
        <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
      </label>
      <label>
        Photos
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={pick} />
      </label>
      {error && <p className="tl-msg error" role="alert">{error}</p>}
      <div className="tl-actions">
        <button type="button" className="tl-btn" disabled={busy} onClick={submit}>Save inspection</button>
      </div>
    </div>
  );
}

/* ---------- finance form ---------- */

function PaymentForm({ order, busy, onSubmit }) {
  const [f, setF] = useState({ milestone: "order_advance", amount: String(order.amount), status: "received", provider: "", ref: "" });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <div className="tl-form">
      <h4>Record a payment</h4>
      <p className="tl-hint">This records what happened. It does not move money.</p>
      <div className="tl-two">
        <label>Milestone
          <select value={f.milestone} onChange={(e) => {
            const m = e.target.value;
            setF((s) => ({ ...s, milestone: m, amount: m === "security_deposit" ? String(order.deposit_amount ?? 0) : String(order.amount) }));
          }}>
            {/* the deposit only applies to leases */}
            {Object.entries(MILESTONE_LABELS).filter(([k]) => k !== "security_deposit" || order.deal_type === "lease").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Amount (₹)<input type="number" min="0" value={f.amount} onChange={set("amount")} /></label>
        <label>Status
          <select value={f.status} onChange={set("status")}>
            {["pending", "received", "failed", "refunded"].map((s) => <option key={s} value={s}>{PAYMENT_STATUS_LABELS[s]}</option>)}
          </select>
        </label>
        <label>Bank / provider<input value={f.provider} onChange={set("provider")} /></label>
      </div>
      <label>Reference (UTR / transaction id)<input value={f.ref} onChange={set("ref")} /></label>
      <div className="tl-actions">
        <button type="button" className="tl-btn" disabled={busy} onClick={() => onSubmit(f)}>Save payment</button>
      </div>
    </div>
  );
}

/* ---------- page ---------- */

export default function OrderDetail() {
  const { id } = useParams();
  const { staffRole } = useAuth();
  const ops = ["platform_admin", "operations"].includes(staffRole);
  const fin = ["platform_admin", "finance"].includes(staffRole);

  const [order, setOrder] = useState(null);
  const [events, setEvents] = useState([]);
  const [usage, setUsage] = useState([]);
  const [inspections, setInspections] = useState([]);
  const [payments, setPayments] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [photoUrls, setPhotoUrls] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ type: "", text: "" });
  const [shots, setShots] = useState({ start: "", end: "" });

  const load = useCallback(async () => {
    const [o, e, u, i, p, d] = await Promise.all([
      supabase.from("my_orders").select("*").eq("id", id).maybeSingle(),
      supabase.from("order_events").select("*").eq("order_id", id).order("at"),
      supabase.from("usage_logs").select("*").eq("order_id", id).order("shots_start"),
      supabase.from("inspections").select("*").eq("order_id", id),
      supabase.from("my_payments").select("*").eq("order_id", id).order("at"),
      supabase.from("my_shipments").select("*").eq("order_id", id).order("created_at"),
    ]);
    setOrder(o.data ?? null);
    setEvents(e.data ?? []);
    setUsage(u.data ?? []);
    setInspections(i.data ?? []);
    setPayments(p.data ?? []);
    setDeliveries(d.data ?? []);
    setLoading(false);

    const last = (u.data ?? []).reduce((m, x) => Math.max(m, Number(x.shots_end)), 0);
    setShots({ start: String(last), end: "" });

    const paths = (i.data ?? []).flatMap((x) => x.photo_paths ?? []);
    setPhotoUrls(await getInspectionPhotoUrls(paths));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function act(promise, success) {
    setBusy(true);
    setMessage({ type: "", text: "" });
    const { data, error } = await promise;
    if (error) setMessage({ type: "error", text: error.message });
    else {
      setMessage({
        type: "success",
        text: data === "DISPUTED"
          ? "Saved. The tool came back in worse condition than it left, so Takshaya will review before the order closes."
          : success,
      });
      await load();
    }
    setBusy(false);
  }

  const advance = (to, success, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    act(supabase.rpc("advance_order", { p_order_id: id, p_to: to }), success);
  };

  async function saveInspection(stage, { grade, checks, notes, paths }) {
    await act(
      supabase.rpc("record_inspection", {
        p_order_id: id, p_stage: stage, p_grade: grade, p_checklist: checks,
        p_photo_paths: paths, p_notes: notes.trim() || null,
      }),
      "Inspection saved."
    );
  }

  if (loading) return <DashboardLayout><div className="tl-page"><p role="status">Loading...</p></div></DashboardLayout>;
  if (!order) return <DashboardLayout><div className="tl-page"><p><Link to="/orders">← Orders</Link></p><p>Order not found.</p></div></DashboardLayout>;

  const isBuyer = order.i_am_buyer;
  const isSeller = order.i_am_seller;
  const can = (buyer, seller) => (buyer && isBuyer) || (seller && isSeller) || ops;
  const hand = inspections.find((x) => x.stage === "handover");
  const ret = inspections.find((x) => x.stage === "return");
  const s = order.status;
  const isLease = order.deal_type === "lease";

  const waiting = {
    PLACED: isBuyer ? "Waiting for the seller to confirm." : "",
    CONFIRMED: isLease
      ? (isBuyer ? "Waiting for the owner to hand over the tool and start the lease." : "")
      : (isBuyer ? "Your order is confirmed. Confirm here once the tool has been delivered." : "Waiting for the buyer to confirm delivery."),
    COMPLETED: isLease
      ? (isSeller ? "Waiting for the buyer to send the tool back." : "")
      : "Takshaya will close the order after settlement.",
    RETURN_PENDING: isBuyer ? "Waiting for the owner to inspect the returned tool." : "",
    DISPUTED: "Takshaya is reviewing the return condition.",
    INSPECTED: "Takshaya will close the order after settlement and the deposit refund.",
  }[s];

  async function logUsage() {
    const start = Number(shots.start), end = Number(shots.end);
    if (!(end >= start) || shots.end === "") return setMessage({ type: "error", text: "Enter an end count that is not below the start count." });
    await act(supabase.rpc("log_usage", { p_order_id: id, p_shots_start: start, p_shots_end: end }), "Usage saved.");
  }

  async function savePayment(f) {
    const amount = Number(f.amount);
    if (!(amount >= 0)) return setMessage({ type: "error", text: "Enter a valid amount." });
    await act(supabase.rpc("record_payment", {
      p_order_id: id, p_milestone: f.milestone, p_amount: amount, p_status: f.status,
      p_provider: f.provider.trim() || null, p_provider_ref: f.ref.trim() || null,
    }), "Payment saved.");
  }

  const totalShots = usage.reduce((a, u) => a + Number(u.shots_end) - Number(u.shots_start), 0);

  return (
    <DashboardLayout>
      <div className="tl-page">
        <p><Link to="/orders">← Orders</Link></p>
        <div>
          <span className={`tl-chip ${s}`}>{orderStatusLabel(s, order.deal_type)}</span>{" "}
          <span className="tl-chip">{DEAL_LABELS[order.deal_type]}</span>
        </div>
        <h1>{order.tool_title}</h1>
        <p className="tl-meta">
          {order.order_no} · {order.tool_code} · {order.i_am_seller && !order.i_am_buyer ? "You will be settled " : ""}{rupees(order.amount)} · placed {formatDate(order.created_at)}
        </p>
        {isLease && (
          <p className="tl-meta">
            Lease period {order.lease_days} days (charged pro rata by the day)
            {Number(order.deposit_amount) > 0 ? ` · Refundable security deposit ${rupees(order.deposit_amount)}, returned after the return inspection` : ""}
          </p>
        )}
        {order.base_amount != null && (
          <p className="tl-meta">
            Team view: seller quote {rupees(order.base_amount)} · buyer price {rupees(order.buyer_price)} ({order.buyer_fee_pct}%) · seller payout {rupees(order.supplier_payout)} ({order.supplier_fee_pct}%) · Takshaya keeps {rupees(order.buyer_price - order.supplier_payout)}
          </p>
        )}
        <div className="rv-grid">
          <div className="rv-field"><span>Buyer</span><strong>{order.buyer_name ?? "Takshaya"}</strong></div>
          <div className="rv-field"><span>Tool owner</span><strong>{order.seller_name ?? "Takshaya"}</strong></div>
          {order.starts_on && <div className="rv-field"><span>Started</span><strong>{formatDate(order.starts_on)}</strong></div>}
          {order.ends_on && <div className="rv-field"><span>Completed</span><strong>{formatDate(order.ends_on)}</strong></div>}
        </div>

        {message.text && <p className={`tl-msg ${message.type}`} role="status">{message.text}</p>}
        {waiting && !can(false, false) && <p className="tl-note">{waiting}</p>}

        <h2>Next step</h2>
        <div className="tl-list">
          {s === "PLACED" && can(false, true) && (
            <div className="tl-actions">
              <button type="button" className="tl-btn" disabled={busy} onClick={() => advance("CONFIRMED", "Order confirmed.")}>Confirm order</button>
            </div>
          )}

          {!isLease && s === "CONFIRMED" && can(true, false) && (
            <div className="tl-actions">
              <button type="button" className="tl-btn" disabled={busy}
                onClick={() => advance("COMPLETED", "Delivery confirmed.", "Confirm that you have received the tool?")}>
                Confirm delivery received
              </button>
            </div>
          )}
          {!isLease && s === "COMPLETED" && ops && (
            <div className="tl-actions">
              <button type="button" className="tl-btn" disabled={busy}
                onClick={() => advance("CLOSED", "Order closed.", "Close this order? Make sure payments are settled.")}>
                Close order
              </button>
            </div>
          )}

          {isLease && s === "CONFIRMED" && can(false, true) && !hand && (
            <InspectionForm stage="handover" busy={busy} onSubmit={(v) => saveInspection("handover", v)} />
          )}
          {isLease && s === "CONFIRMED" && can(false, true) && hand && (
            <div className="tl-actions">
              <button type="button" className="tl-btn" disabled={busy} onClick={() => advance("IN_PROJECT", "Project started.")}>Hand over and start project</button>
            </div>
          )}

          {isLease && s === "IN_PROJECT" && (
            <>
              <div className="tl-form">
                <h4>Log tool usage</h4>
                <p className="tl-hint">Enter the shot / stroke counter reading at the start and end of a run. Total so far: {totalShots.toLocaleString("en-IN")}.</p>
                <div className="tl-two">
                  <label>Start count<input type="number" min="0" value={shots.start} onChange={(e) => setShots((x) => ({ ...x, start: e.target.value }))} /></label>
                  <label>End count<input type="number" min="0" value={shots.end} onChange={(e) => setShots((x) => ({ ...x, end: e.target.value }))} /></label>
                </div>
                <div className="tl-actions"><button type="button" className="tl-btn secondary" disabled={busy} onClick={logUsage}>Save usage</button></div>
              </div>
              {can(true, false) && (
                <div className="tl-actions">
                  <button type="button" className="tl-btn" disabled={busy}
                    onClick={() => advance("COMPLETED", "Project marked complete.", "Mark the project complete? Usage can no longer be logged.")}>
                    Mark project complete
                  </button>
                </div>
              )}
            </>
          )}

          {isLease && s === "COMPLETED" && can(true, false) && (
            <div className="tl-actions">
              <button type="button" className="tl-btn" disabled={busy} onClick={() => advance("RETURN_PENDING", "Marked as sent back.")}>Tool sent back to owner</button>
            </div>
          )}

          {isLease && s === "RETURN_PENDING" && can(false, true) && !ret && (
            <InspectionForm stage="return" busy={busy} onSubmit={(v) => saveInspection("return", v)} />
          )}
          {isLease && s === "RETURN_PENDING" && can(false, true) && ret && (
            <div className="tl-actions">
              <button type="button" className="tl-btn" disabled={busy} onClick={() => advance("INSPECTED", "Inspection complete.")}>Complete inspection</button>
            </div>
          )}

          {s === "DISPUTED" && ops && (
            <div className="tl-actions">
              <button type="button" className="tl-btn" disabled={busy}
                onClick={() => advance("INSPECTED", "Review resolved.", "Accept the return inspection and move on?")}>
                Resolve review
              </button>
            </div>
          )}

          {s === "INSPECTED" && ops && (
            <div className="tl-actions">
              <button type="button" className="tl-btn" disabled={busy}
                onClick={() => advance("CLOSED", "Order closed.", "Close this order? Make sure payments are settled.")}>
                Close order
              </button>
            </div>
          )}

          {["PLACED", "CONFIRMED"].includes(s) && (
            <div className="tl-actions">
              <button type="button" className="tl-btn danger" disabled={busy}
                onClick={() => advance("CANCELLED", "Order cancelled.", "Cancel this order? The tool goes back on the market.")}>
                Cancel order
              </button>
            </div>
          )}

        </div>

        {isLease && <h2>Inspections</h2>}
        {isLease && inspections.length === 0 && <p className="tl-meta">None recorded yet.</p>}
        <div className="tl-list">
          {isLease && ["handover", "return"].map((stage) => {
            const x = inspections.find((i) => i.stage === stage);
            if (!x) return null;
            return (
              <div className="tl-subcard" key={stage}>
                <strong>{stage === "handover" ? "At hand-over" : "At return"}: {gradeLabel(x.grade)}</strong>
                <div className="tl-meta">{stamp(x.inspected_at)}</div>
                <ul>
                  {INSPECTION_CHECKS.map((c) => (
                    <li key={c.key}>{x.checklist?.[c.key] === false ? "✗" : "✓"} {c.label}</li>
                  ))}
                </ul>
                {x.notes && <div>{x.notes}</div>}
                <div className="tl-photos">
                  {(x.photo_paths ?? []).map((p) => photoUrls[p] && (
                    <a key={p} href={photoUrls[p]} target="_blank" rel="noopener noreferrer"><img src={photoUrls[p]} alt="Condition" /></a>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {isLease && <h2>Usage</h2>}
        {isLease && (usage.length === 0 ? <p className="tl-meta">No usage logged yet.</p> : (
          <div className="tl-list">
            {usage.map((u) => (
              <div className="tl-subcard" key={u.id}>
                {Number(u.shots_start).toLocaleString("en-IN")} → {Number(u.shots_end).toLocaleString("en-IN")}
                <span className="tl-meta"> ({(Number(u.shots_end) - Number(u.shots_start)).toLocaleString("en-IN")} shots, {stamp(u.logged_at)})</span>
              </div>
            ))}
          </div>
        ))}

        {(isBuyer || isSeller) && (
          <>
            <h2>Delivery</h2>
            {order.freight != null && Number(order.freight) > 0 && isBuyer && (
              <p className="tl-meta">Freight charged: <strong>{rupees(order.freight)}</strong></p>
            )}
            {deliveries.length === 0 ? (
              <p className="tl-meta">Delivery has not been arranged yet. Takshaya arranges it after the order is confirmed and will let you know.</p>
            ) : (
              <div className="tl-list">
                {deliveries.map((d) => (
                  <div className="tl-subcard" key={d.id}>
                    <strong>{d.leg === "return" ? "Return delivery" : "Delivery"}: {SHIPMENT_STATUSES[d.status]}</strong>
                    <div className="tl-meta">
                      {[d.provider, d.vehicle, d.booking_ref && `Booking ${d.booking_ref}`, d.lr_number && `LR ${d.lr_number}`].filter(Boolean).join(" · ")}
                    </div>
                    <div className="tl-meta">{d.pickup_address || "—"} → {d.delivery_address || "—"}</div>
                    <div className="tl-meta">
                      {d.pickup_date ? `Pickup ${formatDate(d.pickup_date)}` : ""}{d.delivered_on ? ` · Delivered ${formatDate(d.delivered_on)}` : ""}
                      {isBuyer && d.charged_amount != null ? ` · Charge ${rupees(d.charged_amount)}` : ""}
                    </div>
                    {d.tracking_url && (
                      <div className="tl-meta"><a href={d.tracking_url} target="_blank" rel="noopener noreferrer">Track shipment</a></div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {(ops || fin) && (
          <ShipmentsPanel orderKey="site_order_id" orderId={order.id} canAdd={ops} canEdit={ops || fin} onChanged={load} />
        )}

        {(isBuyer || ops || fin) && (
          <BillPanel orderId={order.id} order={order} canTerms={ops || fin} canCredit={fin}
            refreshKey={`${order.status}-${payments.length}-${order.freight ?? ""}`} onChanged={load} />
        )}

        {isSeller && !isBuyer && order.status !== "CANCELLED" && <SellerDocs order={order} payments={payments} />}

        <h2>Payments</h2>
        {payments.length === 0 ? <p className="tl-meta">No payments recorded yet.</p> : (
          <div className="tl-list">
            {payments.map((p) => (
              <div className="tl-subcard" key={p.id}>
                <strong>{MILESTONE_LABELS[p.milestone]}{p.amount != null ? `: ${rupees(p.amount)}` : ""}</strong>
                <div className="tl-meta">
                  {PAYMENT_STATUS_LABELS[p.status]}
                  {p.provider ? ` · ${p.provider}` : ""}{p.provider_ref ? ` · ${p.provider_ref}` : ""} · {stamp(p.at)}
                </div>
                {fin && p.status === "received" && p.milestone !== "security_deposit" && (
                  <div className="tl-actions">
                    <button type="button" className="tl-btn secondary" disabled={busy}
                      onClick={() => window.confirm("Mark this payment as settled to the seller?") &&
                        act(supabase.rpc("release_payment", { p_payment_id: p.id }), "Payment marked as settled.")}>
                      Mark as settled
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {fin && <PaymentForm order={order} busy={busy} onSubmit={savePayment} />}

        <h2>Timeline</h2>
        <ul className="tl-timeline">
          {events.map((ev) => (
            <li key={ev.id}>
              <strong>{orderStatusLabel(ev.to_status, order.deal_type)}</strong> <span className="tl-meta">{stamp(ev.at)}</span>
              {ev.note && <div className="tl-meta">{ev.note}</div>}
            </li>
          ))}
        </ul>
      </div>
    </DashboardLayout>
  );
}
