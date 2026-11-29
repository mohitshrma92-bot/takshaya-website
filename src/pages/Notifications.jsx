import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../layouts/DashboardLayout";
import { supabase } from "../lib/supabaseClient";
import "../Styles/listings.css";

export default function Notifications() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from("notifications")
      .select("id, title, body, link, created_at, read_at")
      .order("created_at", { ascending: false })
      .limit(100);

    if (err) {
      console.error("Could not load notifications:", err);
      setError("Could not load notifications.");
    } else {
      setItems(data ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function markRead(ids) {
    if (!ids.length) return;
    const { error: err } = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .in("id", ids);
    if (!err) {
      window.dispatchEvent(new Event("notifications-changed"));
      await load();
    }
  }

  const unread = items.filter((n) => !n.read_at);

  return (
    <DashboardLayout>
      <div className="tl-page">
        <div className="tl-head">
          <h1>Notifications</h1>
          {unread.length > 0 && (
            <button type="button" className="tl-btn secondary" onClick={() => markRead(unread.map((n) => n.id))}>
              Mark all as read
            </button>
          )}
        </div>

        {error && <p className="tl-msg error">{error}</p>}
        {loading && <p role="status">Loading...</p>}
        {!loading && !error && items.length === 0 && <p>Nothing yet. Updates about your requests, quotes and orders appear here.</p>}

        <div className="tl-list">
          {items.map((n) => (
            <article className="tl-card" key={n.id} style={n.read_at ? { opacity: 0.7 } : { borderColor: "#1d4ed8" }}>
              <h3>{n.title}</h3>
              {n.body && <p style={{ margin: 0 }}>{n.body}</p>}
              <div className="tl-meta">{new Date(n.created_at).toLocaleString("en-IN")}</div>
              <div className="tl-actions">
                {n.link && (
                  <Link className="tl-btn" to={n.link} onClick={() => !n.read_at && markRead([n.id])}>
                    Open
                  </Link>
                )}
                {!n.read_at && (
                  <button type="button" className="tl-btn secondary" onClick={() => markRead([n.id])}>
                    Mark as read
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}
