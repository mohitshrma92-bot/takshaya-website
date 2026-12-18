import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import { ORDER_DONE, orderStatusLabel, DEAL_LABELS } from "../../lib/orderInfo";
import { formatDate, rupees } from "../../lib/rfqInfo";
import "../../Styles/listings.css";

export default function Orders() {
  const { staffRole } = useAuth();
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState("ACTIVE");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    supabase
      .from("my_orders")
      .select("*")
      .order("updated_at", { ascending: false })
      .then(({ data, error: err }) => {
        if (!active) return;
        if (err) {
          console.error("Could not load orders:", err);
          setError("Could not load orders.");
        } else setOrders(data ?? []);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const visible = orders.filter((o) => {
    if (filter === "ACTIVE") return !ORDER_DONE.includes(o.status);
    if (filter === "DONE") return ORDER_DONE.includes(o.status);
    return true;
  });

  return (
    <DashboardLayout>
      <div className="tl-page">
        <h1>{staffRole ? "All orders" : "Orders"}</h1>

        <div className="rv-filters">
          {[["ACTIVE", "Active"], ["DONE", "Closed"], ["ALL", "All"]].map(([key, label]) => (
            <button key={key} type="button" className={filter === key ? "active" : ""} onClick={() => setFilter(key)}>
              {label}
            </button>
          ))}
        </div>

        {error && <p className="tl-msg error">{error}</p>}
        {loading && <p role="status">Loading...</p>}
        {!loading && !error && visible.length === 0 && <p>No orders here yet.</p>}

        <div className="tl-list">
          {visible.map((o) => (
            <Link key={o.id} to={`/orders/${o.id}`} className="tl-card" style={{ textDecoration: "none", color: "inherit" }}>
              <div>
                <span className={`tl-chip ${o.status}`}>{orderStatusLabel(o.status, o.deal_type)}</span>{" "}
                <span className="tl-chip">{DEAL_LABELS[o.deal_type]}</span>{" "}
                {o.i_am_buyer && <span className="tl-chip">You are the buyer</span>}
                {o.i_am_seller && <span className="tl-chip">You are the owner</span>}
              </div>
              <h3>{o.tool_title}</h3>
              <div className="tl-meta">
                {o.order_no} · {o.tool_code} · {rupees(o.amount)} · {formatDate(o.created_at)}
              </div>
              <div className="tl-meta">
                {o.buyer_name ?? "Takshaya"} ⇄ {o.seller_name ?? "Takshaya"}
              </div>
            </Link>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}
