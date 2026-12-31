import { esc, printDocument } from "./letterhead";
import { formatDate, rupees } from "./rfqInfo";
import { MILESTONE_LABELS } from "./orderInfo";

/*
  Documents Takshaya raises to the seller. They use only the seller's own view of an order
  (my_orders / my_payments), so they never show the buyer, fee percentages, freight or GST.
*/
const poNumber = (orderNo) => `PO-${String(orderNo || "").replace(/^ORD-/, "")}`;
const itemLine = (order) =>
  `${esc(order.tool_title)}${order.tool_code ? ` (${esc(order.tool_code)})` : ""}`;

export function printPurchaseOrder(order) {
  const lease = order.deal_type === "lease";
  return printDocument({
    title: `${poNumber(order.order_no)} - Takshaya`,
    heading: "Purchase Order",
    metaHtml: `
    PO number: <b>${esc(poNumber(order.order_no))}</b><br>
    PO date: ${esc(formatDate(order.created_at))}<br>
    Order reference: ${esc(order.order_no)}<br>
    To: <b>${esc(order.seller_name || "Supplier")}</b>`,
    bodyHtml: `<table>
      <tr><th>Item</th><th>Type</th><th class="r">Amount payable to you</th></tr>
      <tr><td>${itemLine(order)}</td>
          <td>${lease ? `For lease${order.lease_days ? `, ${esc(order.lease_days)} days` : ""}` : "For sale"}</td>
          <td class="r">${esc(rupees(order.amount))}</td></tr>
    </table>
    <p><b>Terms.</b> Takshaya will settle this amount to you once the order is delivered.
    Please keep the item ready and in the condition described in your listing until it is handed over.</p>
    ${lease && Number(order.deposit_amount) > 0 ? `<p>A refundable security deposit of ${esc(rupees(order.deposit_amount))} is held by Takshaya against this order. It is not part of the amount above.</p>` : ""}`,
  });
}

export function printSettlementStatement(order, payments) {
  const settled = payments.filter((p) => p.status === "released" && p.milestone !== "security_deposit");
  const settledTotal = settled.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const payout = Number(order.amount);
  const balance = Math.max(payout - settledTotal, 0);
  const rows = settled.map((p) => `<tr><td>${esc(MILESTONE_LABELS[p.milestone] || p.milestone)}</td><td>${esc(formatDate(p.at))}</td><td class="r">${esc(rupees(p.amount))}</td></tr>`).join("")
    || `<tr><td colspan="3">Nothing has been settled yet.</td></tr>`;
  return printDocument({
    title: `Settlement ${order.order_no} - Takshaya`,
    heading: "Settlement Statement",
    metaHtml: `
    To: <b>${esc(order.seller_name || "Supplier")}</b><br>
    Order: <b>${esc(order.order_no)}</b> (${esc(poNumber(order.order_no))})<br>
    Item: ${itemLine(order)}<br>
    Statement date: ${esc(formatDate(new Date().toISOString()))}`,
    bodyHtml: `<table>
      <tr><th>Settled to you</th><th>Date</th><th class="r">Amount</th></tr>
      ${rows}
      <tr class="strong top"><td colspan="2">Amount payable to you for this order</td><td class="r">${esc(rupees(payout))}</td></tr>
      <tr><td colspan="2">Settled so far</td><td class="r">${esc(rupees(settledTotal))}</td></tr>
      <tr class="strong top"><td colspan="2">Balance still to be settled</td><td class="r">${esc(rupees(balance))}</td></tr>
    </table>`,
    footer: "This statement shows amounts settled to you by Takshaya for the order above. It is computer generated and needs no signature.",
  });
}
