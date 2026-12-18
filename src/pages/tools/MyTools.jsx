import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { supabase } from "../../lib/supabaseClient";
import { categoryLabel, subcategoryLabel } from "../../lib/categories";
import { TOOL_STATUS_LABELS, toolTypeLabel } from "../../lib/toolInfo";
import "../../Styles/listings.css";

const EDITABLE = ["DRAFT", "REJECTED", "AVAILABLE", "MAINTENANCE", "PENDING_REVIEW"];

export default function MyTools() {
  const [tools, setTools] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [message, setMessage] = useState({ type: "", text: "" });

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("tools")
      .select(
        "id, tool_code, category, subcategory, listing_type, tool_type, title, city, state, status, rejection_reason, photos, ownership_proof_path, updated_at"
      )
      .order("updated_at", { ascending: false });

    if (error) {
      console.error("Could not load tools:", error);
      setMessage({ type: "error", text: "Could not load your listings." });
    } else {
      setTools(data ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function changeStatus(tool, status, successText) {
    setBusyId(tool.id);
    setMessage({ type: "", text: "" });

    const { error } = await supabase
      .from("tools")
      .update({ status })
      .eq("id", tool.id);

    if (error) {
      setMessage({ type: "error", text: error.message });
    } else {
      setMessage({ type: "success", text: successText });
      await load();
    }
    setBusyId(null);
  }

  async function removeDraft(tool) {
    if (!window.confirm(`Delete the draft "${tool.title}"?`)) return;
    setBusyId(tool.id);

    const { error } = await supabase.from("tools").delete().eq("id", tool.id);

    if (error) {
      setMessage({ type: "error", text: error.message });
    } else {
      setMessage({ type: "success", text: "Draft deleted." });
      await load();
    }
    setBusyId(null);
  }

  function retire(tool) {
    if (!window.confirm(`Retire "${tool.title}"? It will no longer be offered.`)) return;
    changeStatus(tool, "RETIRED", "Listing retired.");
  }

  const readyToSubmit = (t) =>
    (t.photos?.length ?? 0) > 0 && Boolean(t.ownership_proof_path);

  return (
    <DashboardLayout>
      <div className="tl-page">
        <div className="tl-head">
          <h1>My tool listings</h1>
          <Link className="tl-btn" to="/tools/new">+ List a tool</Link>
        </div>

        <p className="rv-intro">
          Tools you list stay private until our team has checked them. Buyers
          never see your company name until an order is placed.
        </p>

        {message.text && (
          <p className={`tl-msg ${message.type}`} role="status">{message.text}</p>
        )}

        {loading && <p role="status">Loading...</p>}

        {!loading && tools.length === 0 && (
          <p>You have not listed any tools yet.</p>
        )}

        <div className="tl-list">
          {tools.map((tool) => {
            const busy = busyId === tool.id;
            return (
              <article className="tl-card" key={tool.id}>
                <div>
                  <span className={`tl-chip ${tool.status}`}>
                    {TOOL_STATUS_LABELS[tool.status] || tool.status}
                  </span>
                </div>
                <h3>{tool.title} <span className="tl-chip">{tool.listing_type === "lease" ? "For lease" : "For sale"}</span></h3>
                <div className="tl-meta">
                  {tool.tool_code} · {categoryLabel(tool.category)}{tool.subcategory ? ` · ${subcategoryLabel(tool.category, tool.subcategory)}` : ""}{tool.category === "moulds_dies" ? ` · ${toolTypeLabel(tool.tool_type)}` : ""}
                  {tool.city || tool.state
                    ? ` · ${[tool.city, tool.state].filter(Boolean).join(", ")}`
                    : ""}
                </div>

                {tool.status === "REJECTED" && tool.rejection_reason && (
                  <p className="tl-msg error">
                    Reason from our team: {tool.rejection_reason}
                  </p>
                )}

                {["DRAFT", "REJECTED", "MAINTENANCE"].includes(tool.status) &&
                  !readyToSubmit(tool) && (
                    <p className="tl-note">
                      Add at least one photo and an ownership document before
                      submitting.
                    </p>
                  )}

                <div className="tl-actions">
                  {EDITABLE.includes(tool.status) && (
                    <Link className="tl-btn secondary" to={`/tools/${tool.id}/edit`}>
                      Edit
                    </Link>
                  )}

                  {["DRAFT", "REJECTED", "MAINTENANCE"].includes(tool.status) && (
                    <button
                      type="button"
                      className="tl-btn"
                      disabled={busy || !readyToSubmit(tool)}
                      onClick={() =>
                        changeStatus(tool, "PENDING_REVIEW", "Sent for review.")
                      }
                    >
                      Submit for review
                    </button>
                  )}

                  {tool.status === "PENDING_REVIEW" && (
                    <button
                      type="button"
                      className="tl-btn secondary"
                      disabled={busy}
                      onClick={() =>
                        changeStatus(tool, "DRAFT", "Moved back to draft.")
                      }
                    >
                      Withdraw
                    </button>
                  )}

                  {tool.status === "DRAFT" && (
                    <button
                      type="button"
                      className="tl-btn danger"
                      disabled={busy}
                      onClick={() => removeDraft(tool)}
                    >
                      Delete draft
                    </button>
                  )}

                  {["AVAILABLE", "MAINTENANCE", "DRAFT"].includes(tool.status) && (
                    <button
                      type="button"
                      className="tl-btn danger"
                      disabled={busy}
                      onClick={() => retire(tool)}
                    >
                      Retire
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </DashboardLayout>
  );
}
