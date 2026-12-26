import { useCallback, useEffect, useState } from "react";

import { supabase } from "../../lib/supabaseClient";
import { formatDate, rupees } from "../../lib/rfqInfo";
import { printBill } from "../../lib/billPdf";

/*
  The final bill for one order: price, freight, GST, total, then advance, credit notes and the
  balance due. The buyer and the team see it; the seller does not. The team can set the GST rates,
  advance and credit period, and finance can issue credit notes.
*/
export default function BillPanel({ orderId, order, canTerms, canCredit, refreshKey, onChanged }) {
  const [bill, setBill] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ type: "", text: "" });
  const [terms, setTerms] = useState(null);
  const [cn, setCn] = useState({ amount: "", reason: "" });

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("order_bill", { p_order: orderId });
    if (e) {
      console.error(e);
      setError("Could not load the bill.");
      return;
    }
    setError("");
    setBill(data);
    setTerms((t) => t ?? {
      gstGoods: String(data.gst_goods_rate), gstFreight: String(data.gst_freight_rate),
      advance: String(data.advance_pct), credit: String(data.credit_days),
    });
  }, [orderId]);

  useEffect(() => { load(); }, [load, refreshKey]);

  async function run(promise, okText) {
    setBusy(true); setMsg({ type: "", text: "" });
    const { error: e } = await promise;
    setBusy(false);
    if (e) { setMsg({ type: "error", text: e.message }); return; }
    setMsg({ type: "success", text: okText });
    setTerms(null);
    await load();
    onChanged?.();
  }

  const saveTerms = () => run(supabase.rpc("set_order_terms", {
    p_order: orderId, p_gst_goods: Number(terms.gstGoods), p_gst_freight: Number(terms.gstFreight),
    p_advance_pct: Number(terms.advance), p_credit_days: parseInt(terms.credit, 10),
  }), "Bill terms saved.");

  const issue = () => {
    const amount = Number(cn.amount);
    if (!(amount > 0)) return setMsg({ type: "error", text: "Enter a credit note amount." });
    if (cn.reason.trim().length < 3) return setMsg({ type: "error", text: "Give a reason." });
    if (!window.confirm(`Issue a credit note of ${rupees(amount)}? The buyer will be told.`)) return;
    run(supabase.rpc("issue_credit_note", { p_order: orderId, p_amount: amount, p_reason: cn.reason.trim() }), "Credit note issued.")
      .then(() => setCn({ amount: "", reason: "" }));
  };

  if (error) return <p className="tl-msg error">{error}</p>;
  if (!bill) return null;

  const row = (label, value, strong) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "4px 0", fontWeight: strong ? 700 : 400 }}>
      <span>{label}</span><span>{value}</span>
    </div>
  );
  const lease = bill.deal_type === "lease";
  const owing = Number(bill.balance_due);

  return (
    <>
      <h2>Bill</h2>
      <div className="tl-actions" style={{ marginBottom: 8 }}>
        <button type="button" className="tl-btn secondary" onClick={() => { if (!printBill(bill, order)) setMsg({ type: "error", text: "Your browser blocked the pop-up. Allow pop-ups for this site and try again." }); }}>Download PDF</button>
      </div>
      {msg.text && <p className={`tl-msg ${msg.type}`} role="status">{msg.text}</p>}
      <div className="tl-subcard">
        {row(lease ? "Lease charge" : "Price", rupees(bill.goods))}
        {row(`GST on ${lease ? "lease charge" : "price"} (${bill.gst_goods_rate}%)`, rupees(bill.gst_goods))}
        {row("Delivery (freight)", rupees(bill.freight))}
        {row(`GST on delivery (${bill.gst_freight_rate}%)`, rupees(bill.gst_freight))}
        <hr />
        {row("Total", rupees(bill.total), true)}
        {Number(bill.advance_pct) > 0 && row(`Advance asked (${bill.advance_pct}%)`, rupees(bill.advance_due))}
        {row("Paid so far", `− ${rupees(bill.paid)}`)}
        {bill.credit_notes.map((c) => <div key={c.note_no}>{row(`Credit note ${c.note_no}: ${c.reason}`, `− ${rupees(c.amount)}`)}</div>)}
        <hr />
        {row(owing < 0 ? "Overpaid" : "Balance due", rupees(Math.abs(owing)), true)}
        <p className="tl-meta">
          {Number(bill.credit_days) > 0
            ? `Credit period ${bill.credit_days} days from delivery${bill.due_date ? `. Due on ${formatDate(bill.due_date)}.` : ". The due date is set once the order is delivered."}`
            : "Payable on delivery."}
        </p>
        {lease && Number(bill.deposit_amount) > 0 && (
          <p className="tl-meta">
            Refundable security deposit {rupees(bill.deposit_amount)}
            {bill.deposit ? ` (${bill.deposit.status === "refunded" ? "refunded" : bill.deposit.status === "received" ? "received" : bill.deposit.status})` : " (not yet received)"}.
            The deposit is separate from the total above.
          </p>
        )}
      </div>

      {canTerms && terms && !["CLOSED", "CANCELLED"].includes(bill.status) && (
        <div className="tl-form">
          <h4>Bill terms (team)</h4>
          <p className="tl-hint">Check the GST rates with your CA. A change updates the bill straight away.</p>
          <div className="tl-two">
            <label>GST on goods (%)<input type="number" min="0" max="28" step="0.01" value={terms.gstGoods} onChange={(e) => setTerms((t) => ({ ...t, gstGoods: e.target.value }))} /></label>
            <label>GST on delivery (%)<input type="number" min="0" max="28" step="0.01" value={terms.gstFreight} onChange={(e) => setTerms((t) => ({ ...t, gstFreight: e.target.value }))} /></label>
            <label>Advance (% of total)<input type="number" min="0" max="100" step="0.01" value={terms.advance} onChange={(e) => setTerms((t) => ({ ...t, advance: e.target.value }))} /></label>
            <label>Credit period (days)<input type="number" min="0" max="180" value={terms.credit} onChange={(e) => setTerms((t) => ({ ...t, credit: e.target.value }))} /></label>
          </div>
          <div className="tl-actions"><button type="button" className="tl-btn" disabled={busy} onClick={saveTerms}>Save terms</button></div>
        </div>
      )}

      {canCredit && bill.status !== "CANCELLED" && (
        <div className="tl-form">
          <h4>Issue a credit note (finance)</h4>
          <div className="tl-two">
            <label>Amount (₹)<input type="number" min="1" value={cn.amount} onChange={(e) => setCn((x) => ({ ...x, amount: e.target.value }))} /></label>
            <label>Reason<input value={cn.reason} maxLength={500} onChange={(e) => setCn((x) => ({ ...x, reason: e.target.value }))} placeholder="e.g. scratch on cavity, short delivery" /></label>
          </div>
          <div className="tl-actions"><button type="button" className="tl-btn secondary" disabled={busy} onClick={issue}>Issue credit note</button></div>
        </div>
      )}
    </>
  );
}
