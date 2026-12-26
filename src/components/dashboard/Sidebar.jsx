import { NavLink, useNavigate } from "react-router-dom";

import { useAuth } from "../../context/AuthContext";
import { useOnboarding } from "../../context/OnboardingContext";

export default function Sidebar({ open = false, onNavigate }) {
  const navigate = useNavigate();
  const { signOut, isReviewer, isStaff } = useAuth();
  const { resetOnboarding } = useOnboarding();

  const handleLogout = async () => {
    await signOut();
    // Clear saved onboarding details (PAN, GSTIN, mobile) from this browser.
    resetOnboarding();
    navigate("/login", { replace: true });
  };

  return (
    <aside className={`sidebar${open ? " is-open" : ""}`}>

      <h2 className="sidebar-logo">
        TAKSHAYA
      </h2>

      <nav onClick={(e) => { if (e.target.closest("a")) onNavigate?.(); }}>

        <NavLink to="/dashboard" end>🏠 Dashboard</NavLink>

        <NavLink to="/marketplace">
          🔍 Marketplace
        </NavLink>

        <NavLink to="/rfqs">
          📨 My Requests
        </NavLink>

        <NavLink to="/rfq-inbox">
          📥 Requests to Quote
        </NavLink>

        <NavLink to="/orders">
          📦 Orders
        </NavLink>

        <NavLink to="/tools">
          🛠 My Tool Listings
        </NavLink>

        <NavLink to="/notifications">
          🔔 Notifications
        </NavLink>

        <NavLink to="/settings">
          ⚙ Settings
        </NavLink>

        {(isReviewer || isStaff) && <p className="sidebar-label">Team</p>}

        {isReviewer && (
          <NavLink to="/admin/review">
            ✅ Review applications
          </NavLink>
        )}

        {isReviewer && (
          <NavLink to="/admin/tools">
            🔎 Review listings
          </NavLink>
        )}

        {isStaff && (
          <>
            <NavLink to="/ops">📊 Operations</NavLink>
            <NavLink to="/ops/requirements">📋 Requirements</NavLink>
            <NavLink to="/ops/parties">👥 Buyers &amp; suppliers</NavLink>
            <NavLink to="/ops/orders">🧾 Managed orders</NavLink>
            <NavLink to="/ops/fees">⚙️ Fee rates</NavLink>
          </>
        )}

        <button type="button" onClick={handleLogout}>
          Log out
        </button>

      </nav>

    </aside>
  );
}