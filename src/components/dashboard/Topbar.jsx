import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";

export default function Topbar({ onMenu }) {
  const { user, application } = useAuth();
  const location = useLocation();
  const [unread, setUnread] = useState(0);

  const companyName =
    application?.legal_company_name ||
    user?.user_metadata?.company_name ||
    "Your company";

  const loadUnread = useCallback(async () => {
    if (!user) return;
    const { count, error } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .is("read_at", null);
    if (!error) setUnread(count ?? 0);
  }, [user]);

  // Refresh when the page changes, when notifications are read, and every minute.
  useEffect(() => {
    loadUnread();
  }, [loadUnread, location.pathname]);

  useEffect(() => {
    window.addEventListener("notifications-changed", loadUnread);
    const timer = setInterval(loadUnread, 60000);
    return () => {
      window.removeEventListener("notifications-changed", loadUnread);
      clearInterval(timer);
    };
  }, [loadUnread]);

  return (
    <header className="topbar">

      <button type="button" className="topbar-menu" onClick={onMenu} aria-label="Open navigation menu">
        <span /><span /><span />
      </button>

      <input
        type="text"
        placeholder="Search tools, RFQs..."
        className="search-box"
      />

      <div className="topbar-right">

        <Link
          to="/notifications"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          style={{ position: "relative", textDecoration: "none" }}
        >
          🔔
          {unread > 0 && (
            <span
              style={{
                position: "absolute",
                top: -6,
                right: -10,
                minWidth: 18,
                height: 18,
                padding: "0 5px",
                borderRadius: 9,
                background: "#dc2626",
                color: "#fff",
                fontSize: 11,
                fontWeight: 700,
                display: "grid",
                placeItems: "center",
              }}
            >
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Link>

        <div className="company-chip">

          <div className="company-avatar">
            {companyName.charAt(0).toUpperCase()}
          </div>

          <span>
            {companyName}
          </span>

        </div>

      </div>

    </header>
  );
}
