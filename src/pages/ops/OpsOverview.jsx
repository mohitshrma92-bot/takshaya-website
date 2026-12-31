import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import { REQ_STATUSES } from "../../lib/opsInfo";
import { rupees } from "../../lib/rfqInfo";
import "../../Styles/listings.css";

const Card = ({ label, value, sub }) => (
  <div className="tl-card">
    <div className="tl-meta">{label}</div>
    <div className="tl-money">{value}</div>
    {sub && <div className="tl-meta">{sub}</div>}
  </div>
);

export default function OpsOverview() {
  const [k, setK] = useState(null);
  const [cash, setCash] = useState(null);
  const [error, setError] = useState("");
  const { staffRole } = useAuth();
  const [remMsg, setRemMsg] = useState("");
  const [remBusy, setRemBusy] = useState(false);
  const canRemind = staffRole === "platform_admin" || staffRole === "finance";

  async function sendReminders() {
    setRemBusy(true);
    setRemMsg("");
    const { data, error: err } = await supabase.rpc("run_payment_reminders");
    setRemBusy(false);
    if (err) setRemMsg("Could not send reminders. Please try again.");
    else setRemMsg(Number(data) === 0 ? "Nothing to send right now. Every reminder due today has already gone out." : `${data} reminder${Number(data) === 1 ? "" : "s"} sent.`);
  }

  useEffect(() => {
    supabase.rpc("ops_cash").then(({ data }) => setCash(data));
    supabase.rpc("ops_kpis").then(({ data, error: err }) => {
      if (err) {
        console.error("Could not load figures:", err);
        setError("Could not load figures.");
      } else setK(data);
    });
  }, []);

  return (
    <DashboardLayout>
      <div className="tl-page">
        <div className="tl-head">
          <h1>Operations</h1>
          <div className="tl-actions">
            <Link className="tl-btn" to="/ops/requirements/new">+ New requirement</Link>
            <Link className="tl-btn secondary" to="/ops/parties">Buyers &amp; suppliers</Link>
            <Link className="tl-btn secondary" to="/ops/requirements">Requirements</Link>
            <Link className="tl-btn secondary" to="/ops/orders">Orders</Link>
          </div>
        </div>

        {error && <p className="tl-msg error">{error}</p>}
        {!k && !error && <p role="status">Loading...</p>}

        {k && (
          <>
            <div className="tl-grid">
              <Card label="Buyers contacted" value={`${k.buyers_contacted} / ${k.buyers_total}`} />
              <Card label="Suppliers identified" value={k.suppliers_identified} sub={`${k.suppliers_verified} verified`} />
              <Card label="Requirements" value={k.requirements_total} />
              <Card label="Quotes received" value={k.quotes_received} />
              <Card label="Orders" value={k.orders_total} sub={`${k.orders_completed} completed · ${k.repeat_buyers} repeat buyers`} />
              <Card label="Order value (GMV)" value={rupees(k.gmv_total)} sub="Not our revenue" />
              <Card label="Takshaya revenue" value={rupees(k.revenue_total)} sub="Margin on orders" />
              <Card label="Contribution" value={rupees(k.contribution_total)} sub="After direct costs" />
              <Card label="Overdue to collect" value={rupees(k.overdue_amount)} sub={`${k.overdue_count} orders`} />
            </div>

            {canRemind && (
              <>
                <h2>Payment reminders</h2>
                <p className="tl-meta">Reminders go out by themselves every morning at 9:00. Use this to send today's reminders now.</p>
                <div className="tl-actions">
                  <button type="button" className="tl-btn secondary" onClick={sendReminders} disabled={remBusy}>{remBusy ? "Sending..." : "Send payment reminders now"}</button>
                </div>
                {remMsg && <p className="tl-msg" role="status">{remMsg}</p>}
              </>
            )}

            {cash && (
              <>
                <h2>Cash position</h2>
                <div className="tl-grid">
                  <Card label="Paid to suppliers, not yet collected" value={rupees(cash.paid_out_not_collected)} sub="Cash we have out" />
                  <Card label="Buyer invoiced, not yet collected" value={rupees(cash.receivable)} sub="Incl. GST and freight" />
                  <Card label="Still to pay suppliers" value={rupees(cash.payable_to_suppliers)} />
                  <Card label="Collected, supplier not yet paid" value={rupees(cash.collected_not_paid_out)} />
                  {cash.payable_to_transporters != null && <Card label="Still to pay transporters" value={rupees(cash.payable_to_transporters)} />}
                </div>
              </>
            )}

            <h2>Requirements by stage</h2>
            <div className="tl-actions">
              {Object.entries(REQ_STATUSES).map(([key, label]) => (
                <span key={key} className="tl-chip">{label}: {k.requirements_by_status?.[key] ?? 0}</span>
              ))}
            </div>

            <h2>Last 12 months</h2>
            {k.monthly?.length === 0 && <p>No orders yet.</p>}
            <div className="tl-list">
              {k.monthly?.map((m) => (
                <div key={m.month} className="tl-subcard">
                  <strong>{m.month}</strong>
                  <span className="tl-meta">{m.orders} orders · revenue {rupees(m.revenue)} · contribution {rupees(m.contribution)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
