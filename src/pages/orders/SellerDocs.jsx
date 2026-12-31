import { useState } from "react";

import { printPurchaseOrder, printSettlementStatement } from "../../lib/sellerDocs";

export default function SellerDocs({ order, payments }) {
  const [blocked, setBlocked] = useState(false);

  const open = (fn) => setBlocked(!fn());

  return (
    <div>
      <h2>Documents</h2>
      <p className="tl-meta">Download your purchase order and settlement statement as PDF.</p>
      <div className="tl-actions">
        <button type="button" className="tl-btn secondary" onClick={() => open(() => printPurchaseOrder(order))}>Purchase order (PDF)</button>
        <button type="button" className="tl-btn secondary" onClick={() => open(() => printSettlementStatement(order, payments))}>Settlement statement (PDF)</button>
      </div>
      {blocked && <p role="alert" style={{ color: "#b42318" }}>Your browser blocked the pop-up. Allow pop-ups for this site and try again.</p>}
    </div>
  );
}
