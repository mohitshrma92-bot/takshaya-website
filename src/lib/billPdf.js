import logo from "../assets/logo/takshaya-logo.png";
import { formatDate, rupees } from "./rfqInfo";

/*
  Opens the bill as a letterhead page and starts the browser's print dialog, where the person
  chooses "Save as PDF". No extra library is needed. The page is a bill / statement of account,
  not a GST tax invoice (that needs GSTIN, HSN and an invoice number).
*/
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function printBill(bill, order) {
  const lease = bill.deal_type === "lease";
  const owing = Number(bill.balance_due);
  const line = (label, value, cls = "") => `<tr class="${cls}"><td>${esc(label)}</td><td class="r">${esc(value)}</td></tr>`;

  const rows = [
    line(lease ? "Lease charge" : "Price", rupees(bill.goods)),
    line(`GST on ${lease ? "lease charge" : "price"} (${bill.gst_goods_rate}%)`, rupees(bill.gst_goods)),
    line("Delivery (freight)", rupees(bill.freight)),
    line(`GST on delivery (${bill.gst_freight_rate}%)`, rupees(bill.gst_freight)),
    line("Total", rupees(bill.total), "strong top"),
    Number(bill.advance_pct) > 0 ? line(`Advance asked (${bill.advance_pct}%)`, rupees(bill.advance_due)) : "",
    line("Paid so far", `- ${rupees(bill.paid)}`),
    ...bill.credit_notes.map((c) => line(`Credit note ${c.note_no}: ${c.reason}`, `- ${rupees(c.amount)}`)),
    line(owing < 0 ? "Overpaid" : "Balance due", rupees(Math.abs(owing)), "strong top"),
  ].join("");

  const terms = Number(bill.credit_days) > 0
    ? `Credit period ${bill.credit_days} days from delivery.${bill.due_date ? ` Due on ${formatDate(bill.due_date)}.` : ""}`
    : "Payable on delivery.";
  const deposit = lease && Number(bill.deposit_amount) > 0
    ? `<p>Refundable security deposit: ${esc(rupees(bill.deposit_amount))}. The deposit is separate from the total above.</p>` : "";

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Bill ${esc(bill.order_no)} - Takshaya</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 13px; margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #0b3d2e; padding-bottom: 12px; }
  .head img { height: 48px; }
  .head .co { text-align: right; font-size: 12px; line-height: 1.5; color: #333; }
  h1 { font-size: 20px; margin: 22px 0 4px; }
  .meta { color: #444; margin-bottom: 18px; line-height: 1.6; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 7px 4px; border-bottom: 1px solid #e3e3e3; }
  td.r { text-align: right; white-space: nowrap; }
  tr.strong td { font-weight: 700; font-size: 14px; }
  tr.top td { border-top: 2px solid #111; }
  p { line-height: 1.5; }
  .foot { margin-top: 36px; border-top: 1px solid #ccc; padding-top: 10px; font-size: 11px; color: #555; }
</style></head><body>
  <div class="head">
    <img id="logo" src="${esc(new URL(logo, window.location.href).href)}" alt="Takshaya">
    <div class="co"><b>Takshaya</b><br>www.takshaya.com<br>support@takshaya.com</div>
  </div>
  <h1>Bill</h1>
  <div class="meta">
    Order: <b>${esc(bill.order_no)}</b><br>
    ${order?.tool_title ? `Item: ${esc(order.tool_title)}${order.tool_code ? ` (${esc(order.tool_code)})` : ""}<br>` : ""}
    ${order?.created_at ? `Order date: ${esc(formatDate(order.created_at))}<br>` : ""}
    Bill printed: ${esc(formatDate(new Date().toISOString()))}
  </div>
  <table>${rows}</table>
  <p>${esc(terms)}</p>
  ${deposit}
  <div class="foot">This is a bill for the order shown above and a statement of the amount due. It is computer generated and needs no signature.</div>
</body></html>`;

  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  const go = () => { w.focus(); w.print(); };
  const img = w.document.getElementById("logo");
  if (img && !img.complete) { img.onload = go; img.onerror = go; } else { setTimeout(go, 200); }
  return true;
}
