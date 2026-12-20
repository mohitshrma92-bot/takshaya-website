import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "../../context/AuthContext";
import { useOnboarding } from "../../context/OnboardingContext";

export default function Sidebar() {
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
    <aside className="sidebar">

      <h2 className="sidebar-logo">
        TAKSHAYA
      </h2>

      <nav>

        <Link to="/dashboard">🏠 Dashboard</Link>

        <Link to="/marketplace">
          🔍 Marketplace
        </Link>

        <Link to="/rfqs">
          📨 My Requests
        </Link>

        <Link to="/rfq-inbox">
          📥 Requests to Quote
        </Link>

        <Link to="/orders">
          📦 Orders
        </Link>

        <Link to="/tools">
          🛠 My Tool Listings
        </Link>

        <Link to="/notifications">
          🔔 Notifications
        </Link>

        <Link to="/settings">
          ⚙ Settings
        </Link>

        {isReviewer && (
          <Link to="/admin/review">
            ✅ Review applications
          </Link>
        )}

        {isReviewer && (
          <Link to="/admin/tools">
            🔎 Review listings
          </Link>
        )}

        {isStaff && (
          <>
            <Link to="/ops">📊 Operations</Link>
            <Link to="/ops/requirements">📋 Requirements</Link>
            <Link to="/ops/parties">👥 Buyers &amp; suppliers</Link>
            <Link to="/ops/orders">🧾 Managed orders</Link>
            <Link to="/ops/fees">⚙️ Fee rates</Link>
          </>
        )}

        <button type="button" onClick={handleLogout}>
          Log out
        </button>

      </nav>

    </aside>
  );
}