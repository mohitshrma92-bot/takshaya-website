import { categoryLabel, subcategoryLabel } from "../../lib/categories";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { supabase } from "../../lib/supabaseClient";
import { openRfqFile } from "../../lib/rfqFiles";
import { toolTypeLabel } from "../../lib/toolInfo";
import {
  QUOTE_STATUS_LABELS,
  RFQ_STATUS_LABELS,
  formatDate,
  rupees,
} from "../../lib/rfqInfo";
import "../../Styles/listings.css";

export default function MyRFQs() {
  const [rfqs, setRfqs] = useState([]);
  const [quotes, setQuotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ type: "", text: "" });

  const load = useCallback(async () => {
    const [{ data: r, error: e1 }, { data: q, error: e2 }] = await Promise.all([
      supabase.from("rfqs").select("*").order("created_at", { ascending: false }),
      supabase.from("quotes_received").select("*").order("amount", { ascending: true }),
    ]);

    if (e1 || e2) {
      console.error("Could not load requests:", e1 || e2);
      setMessage({ type: "error", text: "Could not load your requests." });
    } else {
      const grouped = {};
      (q ?? []).forEach((x) => (grouped[x.rfq_id] = [...(grouped[x.rfq_id] ?? []), x]));
      setRfqs(r ?? []);
      setQuotes(grouped);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(promise, success) {
    setBusy(true);
    setMessage({ type: "", text: "" });
    const { error } = await promise;
    if (error) setMessage({ type: "error", text: error.message });
    else {
      setMessage({ type: "success", text: success });
      await load();
    }
    setBusy(false);
  }

  function accept(quote) {
    if (!window.confirm(`Accept the quote of ${rupees(quote.amount)} and place the order?`)) return;
    run(
      supabase.rpc("accept_quote", { p_quote_id: quote.id }),
      "Order placed. The owner will now confirm it and their company details will be shared."
    );
  }

  function cancel(rfq) {
    if (!window.confirm("Cancel this request? Any quotes will be closed.")) return;
    run(supabase.rpc("cancel_rfq", { p_rfq_id: rfq.id }), "Request cancelled.");
  }

  return (
    <DashboardLayout>
      <div className="tl-page">
        <div className="tl-head">
          <h1>My requests</h1>
          <Link className="tl-btn" to="/rfq/create">+ New request</Link>
        </div>

        {message.text && <p className={`tl-msg ${message.type}`} role="status">{message.text}</p>}
        {loading && <p role="status">Loading...</p>}
        {!loading && rfqs.length === 0 && <p>You have not raised any requests yet.</p>}

        <div className="tl-list">
          {rfqs.map((rfq) => {
            const list = quotes[rfq.id] ?? [];
            const open = ["OPEN", "QUOTED"].includes(rfq.status);
            return (
              <article className="tl-card" key={rfq.id}>
                <div>
                  <span className={`tl-chip ${rfq.status}`}>{RFQ_STATUS_LABELS[rfq.status]}</span>{" "}
                  {rfq.target_tool_id && <span className="tl-chip">Direct enquiry</span>}
                </div>
                <h3>{rfq.title}</h3>
                <div className="tl-meta">
                  {rfq.rfq_no} · {formatDate(rfq.created_at)}
                  {` · ${categoryLabel(rfq.category)}`}{rfq.subcategory ? ` · ${subcategoryLabel(rfq.category, rfq.subcategory)}` : ""}{rfq.tool_type ? ` · ${toolTypeLabel(rfq.tool_type)}` : ""}
                  {rfq.deal_type === "lease" ? ` · lease for ${rfq.lease_days} days` : ""}
                  {rfq.needed_by ? ` · needed by ${formatDate(rfq.needed_by)}` : ""}
                </div>
                <p>{rfq.requirement}</p>

                {rfq.drawing_path && (
                  <div className="tl-actions">
                    <button type="button" className="tl-btn secondary"
                      onClick={() => openRfqFile(rfq.drawing_path).catch((e) => setMessage({ type: "error", text: e.message }))}>
                      Open drawing
                    </button>
                  </div>
                )}

                {list.length > 0 && <h4>Quotes ({list.length})</h4>}
                {list.map((q) => (
                  <div className="tl-subcard" key={q.id}>
                    <div className="tl-money">{rupees(q.amount)}{q.lease_days ? ` for ${q.lease_days} days` : ""}</div>
                    {Number(q.deposit_amount) > 0 && (
                      <div className="tl-meta">Plus a refundable security deposit of {rupees(q.deposit_amount)}, returned after the tool is back and inspected.</div>
                    )}
                    <div>{q.tool_title} <span className="tl-meta">({q.tool_code})</span></div>
                    <div className="tl-meta">
                      Condition {q.tool_condition || "-"} · {Number(q.tool_total_shots).toLocaleString("en-IN")} shots
                      {q.tool_state ? ` · ${q.tool_city ? q.tool_city + ", " : ""}${q.tool_state}` : ""}
                    </div>
                    {q.terms && <div>{q.terms}</div>}
                    {q.valid_until && <div className="tl-meta">Valid until {formatDate(q.valid_until)}</div>}
                    <div className="tl-meta">{QUOTE_STATUS_LABELS[q.status]}</div>
                    {open && q.status === "SUBMITTED" && (
                      <div className="tl-actions">
                        <button type="button" className="tl-btn" disabled={busy} onClick={() => accept(q)}>
                          Accept and place order
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                {open && (
                  <div className="tl-actions">
                    <button type="button" className="tl-btn danger" disabled={busy} onClick={() => cancel(rfq)}>
                      Cancel request
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </DashboardLayout>
  );
}
