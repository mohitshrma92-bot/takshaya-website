import { esc, printDocument } from "./letterhead";
import { formatDate, rupees } from "./rfqInfo";

/*
  Opens the bill as a letterhead page and starts the browser's print dialog, where the person
  chooses "Save as PDF". No extra library is needed. The page is a bill / statement of account,
  not a GST tax invoice (that needs GSTIN, HSN and an invoice number).
*/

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

  return printDocument({
    title: `Bill ${bill.order_no} - Takshaya`,
    heading: "Bill",
    metaHtml: `
    Order: <b>${esc(bill.order_no)}</b><br>
    ${order?.tool_title ? `Item: ${esc(order.tool_title)}${order.tool_code ? ` (${esc(order.tool_code)})` : ""}<br>` : ""}
    ${order?.created_at ? `Order date: ${esc(formatDate(order.created_at))}<br>` : ""}
    Bill printed: ${esc(formatDate(new Date().toISOString()))}`,
    bodyHtml: `<table>${rows}</table>
  <p>${esc(terms)}</p>
  ${deposit}`,
    footer: "This is a bill for the order shown above and a statement of the amount due. It is computer generated and needs no signature.",
  });
}
