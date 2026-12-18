import { useCallback, useEffect, useState } from "react";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import { CATEGORIES, categoryLabel, subcategoryLabel } from "../../lib/categories";
import { openRfqFile } from "../../lib/rfqFiles";
import { toolTypeLabel } from "../../lib/toolInfo";
import { QUOTE_STATUS_LABELS, formatDate } from "../../lib/rfqInfo";
import "../../Styles/listings.css";

/*
 * Requests from other verified companies that this company can quote on.
 * The buyer's name is not shown.
 */

export default function RFQInbox() {
  const { user } = useAuth();
  const [rfqs, setRfqs] = useState([]);
  const [myTools, setMyTools] = useState([]);
  const [myQuotes, setMyQuotes] = useState({});
  const [openId, setOpenId] = useState(null);
  const [category, setCategory] = useState("");
  const [form, setForm] = useState({ tool_id: "", amount: "", terms: "", valid_until: "" });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ type: "", text: "" });

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from("rfq_inbox").select("*").order("created_at", { ascending: false }),
      supabase.from("tools").select("id, title, tool_code, category, listing_type").eq("owner_id", user.id).eq("status", "AVAILABLE"),
      supabase.from("quotes").select("id, rfq_id, amount, status").eq("seller_id", user.id),
    ]);

    if (a.error || b.error || c.error) {
      console.error("Could not load inbox:", a.error || b.error || c.error);
      setMessage({ type: "error", text: "Could not load requests." });
    } else {
      setRfqs(a.data ?? []);
      setMyTools(b.data ?? []);
      setMyQuotes(Object.fromEntries((c.data ?? []).map((q) => [q.rfq_id, q])));
    }
    setLoading(false);
  }, [user.id]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = category ? rfqs.filter((r) => r.category === category) : rfqs;

  function startQuote(rfq) {
    const locked = rfq.target_tool_id || "";
    setOpenId(rfq.id);
    setForm({
      tool_id: locked || (() => {
        const fit = myTools.filter((t) => t.category === rfq.category && t.listing_type === rfq.deal_type);
        return fit.length === 1 ? fit[0].id : "";
      })(),
      amount: "",
      terms: "",
      valid_until: "",
    });
    setMessage({ type: "", text: "" });
  }

  async function sendQuote(rfq) {
    const isLease = rfq.deal_type === "lease";
    const amount = Number(form.amount);
    if (!form.tool_id) return setMessage({ type: "error", text: "Choose which tool you are offering." });
    if (!isLease && !(amount > 0)) return setMessage({ type: "error", text: "Enter your price in rupees." });

    setBusy(true);
    const { error } = await supabase.rpc("submit_quote", {
      p_rfq_id: rfq.id,
      p_tool_id: form.tool_id,
      p_amount: isLease ? null : amount,
      p_terms: form.terms.trim() || null,
      p_valid_until: form.valid_until || null,
    });

    if (error) setMessage({ type: "error", text: error.message });
    else {
      setMessage({ type: "success", text: "Quote sent." });
      setOpenId(null);
      await load();
    }
    setBusy(false);
  }

  async function withdraw(quote) {
    if (!window.confirm("Withdraw this quote?")) return;
    setBusy(true);
    const { error } = await supabase.rpc("withdraw_quote", { p_quote_id: quote.id });
    if (error) setMessage({ type: "error", text: error.message });
    else {
      setMessage({ type: "success", text: "Quote withdrawn." });
      await load();
    }
    setBusy(false);
  }

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  return (
    <DashboardLayout>
      <div className="tl-page">
        <h1>Requests to quote</h1>
        <p className="rv-intro">
          Requests from verified companies that match your listings. Buyers
          see your tool and price, not your company name, until they order.
        </p>

        {message.text && <p className={`tl-msg ${message.type}`} role="status">{message.text}</p>}
        {loading && <p role="status">Loading...</p>}
        <div className="tl-filters">
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
            <option value="">All categories</option>
            {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        {!loading && shown.length === 0 && <p>No requests right now.</p>}
        {!loading && myTools.length === 0 && rfqs.length > 0 && (
          <p className="tl-note">You need a live tool listing before you can send a quote.</p>
        )}

        <div className="tl-list">
          {shown.map((rfq) => {
            const mine = myQuotes[rfq.id];
            const active = mine && mine.status === "SUBMITTED";
            return (
              <article className="tl-card" key={rfq.id}>
                <div>
                  {rfq.target_tool_id && <span className="tl-chip">Enquiry on your listing</span>}{" "}
                  <span className="tl-chip">{rfq.deal_type === "lease" ? `Lease request · ${rfq.lease_days} days` : "Purchase request"}</span>
                </div>
                <h3>{rfq.title}</h3>
                <div className="tl-meta">
                  {rfq.rfq_no} · {formatDate(rfq.created_at)}
                  {` · ${categoryLabel(rfq.category)}`}{rfq.subcategory ? ` · ${subcategoryLabel(rfq.category, rfq.subcategory)}` : ""}{rfq.tool_type ? ` · ${toolTypeLabel(rfq.tool_type)}` : ""}
                  {rfq.industry ? ` · ${rfq.industry}` : ""}
                  {rfq.preferred_state ? ` · prefers ${rfq.preferred_state}` : ""}
                </div>
                <p>{rfq.requirement}</p>
                <div className="tl-meta">
                  {rfq.quantity ? `Quantity: ${rfq.quantity}. ` : ""}
                  {rfq.annual_volume ? `Volume: ${rfq.annual_volume}. ` : ""}
                  {rfq.needed_by ? `Needed by ${formatDate(rfq.needed_by)}.` : ""}
                </div>

                <div className="tl-actions">
                  {rfq.drawing_path && (
                    <button type="button" className="tl-btn secondary"
                      onClick={() => openRfqFile(rfq.drawing_path).catch((e) => setMessage({ type: "error", text: e.message }))}>
                      Open drawing
                    </button>
                  )}
                  {mine && (
                    <span className="tl-chip">
                      Your quote: {QUOTE_STATUS_LABELS[mine.status]}
                    </span>
                  )}
                  {active && (
                    <button type="button" className="tl-btn danger" disabled={busy} onClick={() => withdraw(mine)}>
                      Withdraw quote
                    </button>
                  )}
                  {(!mine || mine.status === "WITHDRAWN") && !rfq.i_quoted && myTools.length > 0 && openId !== rfq.id && (
                    <button type="button" className="tl-btn" onClick={() => startQuote(rfq)}>
                      Send a quote
                    </button>
                  )}
                </div>

                {openId === rfq.id && (
                  <div className="tl-form">
                    <label>
                      Tool you are offering
                      <select value={form.tool_id} onChange={set("tool_id")} disabled={Boolean(rfq.target_tool_id)}>
                        <option value="">Choose...</option>
                        {myTools
                          .filter((t) => rfq.target_tool_id || (t.category === rfq.category && t.listing_type === rfq.deal_type))
                          .map((t) => (
                            <option key={t.id} value={t.id}>{t.title} ({t.tool_code})</option>
                          ))}
                      </select>
                      {!rfq.target_tool_id && !myTools.some((t) => t.category === rfq.category && t.listing_type === rfq.deal_type) && (
                        <span className="tl-hint">
                          You have no live {rfq.deal_type === "lease" ? "lease" : "sale"} listing in {categoryLabel(rfq.category)}. List one to quote on this.
                        </span>
                      )}
                    </label>
                    <div className="tl-two">
                      {rfq.deal_type === "lease" ? (
                        <p className="tl-hint">
                          The lease charge for {rfq.lease_days} days is worked out by Takshaya from your declared value, so you do not enter a price.
                        </p>
                      ) : (
                        <label>
                          Price (₹, excluding GST)
                          <input type="number" min="1" value={form.amount} onChange={set("amount")} />
                        </label>
                      )}
                      <label>
                        Valid until
                        <input type="date" value={form.valid_until} onChange={set("valid_until")} />
                      </label>
                    </div>
                    <label>
                      Terms (optional)
                      <textarea rows={3} value={form.terms} onChange={set("terms")} maxLength={2000}
                        placeholder="Period, delivery, who pays transport, anything else" />
                    </label>
                    <div className="tl-actions">
                      <button type="button" className="tl-btn" disabled={busy} onClick={() => sendQuote(rfq)}>
                        Send quote
                      </button>
                      <button type="button" className="tl-btn secondary" onClick={() => setOpenId(null)}>
                        Cancel
                      </button>
                    </div>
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
