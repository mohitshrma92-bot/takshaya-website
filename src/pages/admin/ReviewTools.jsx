import { useCallback, useEffect, useMemo, useState } from "react";

import DashboardLayout from "../../layouts/DashboardLayout";
import { supabase } from "../../lib/supabaseClient";
import { getKycDocumentUrl } from "../../lib/kycUpload";
import { getPhotoUrls } from "../../lib/toolFiles";
import {
  SPEC_FIELDS,
  TOOL_STATUS_LABELS,
  toolTypeLabel,
} from "../../lib/toolInfo";
import { categoryLabel, subcategoryLabel } from "../../lib/categories";
import FormattedText from "../../components/FormattedText";
import "../../Styles/admin.css";
import "../../Styles/listings.css";

/*
 * Reviewer-only screen: approve or reject tool listings before buyers can
 * see them. The database enforces the same rule (review_tool function).
 */

const FILTERS = ["PENDING_REVIEW", "AVAILABLE", "REJECTED", "ALL"];

export default function ReviewTools() {
  const [tools, setTools] = useState([]);
  const [owners, setOwners] = useState({});
  const [filter, setFilter] = useState("PENDING_REVIEW");
  const [selectedId, setSelectedId] = useState(null);
  const [photoUrls, setPhotoUrls] = useState({});
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ type: "", text: "" });

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("tools")
      .select("*")
      .neq("status", "DRAFT")
      .order("updated_at", { ascending: false });

    if (error) {
      console.error("Could not load listings:", error);
      setMessage({ type: "error", text: "Could not load listings." });
      setLoading(false);
      return;
    }

    const list = data ?? [];
    setTools(list);

    const ownerIds = [...new Set(list.map((t) => t.owner_id))];
    if (ownerIds.length) {
      const { data: apps } = await supabase
        .from("verification_applications")
        .select("user_id, legal_company_name")
        .in("user_id", ownerIds)
        .neq("status", "REJECTED");
      setOwners(
        Object.fromEntries((apps ?? []).map((a) => [a.user_id, a.legal_company_name]))
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(
    () => tools.filter((t) => filter === "ALL" || t.status === filter),
    [tools, filter]
  );

  const selected = tools.find((t) => t.id === selectedId) || null;

  useEffect(() => {
    setReason("");
    setPhotoUrls({});
    if (!selected) return;
    let active = true;
    getPhotoUrls((selected.photos ?? []).map((p) => p.path)).then((urls) => {
      if (active) setPhotoUrls(urls);
    });
    return () => {
      active = false;
    };
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openProof() {
    try {
      window.open(await getKycDocumentUrl(selected.ownership_proof_path), "_blank", "noopener");
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
  }

  async function decide(approve) {
    if (!approve && !reason.trim()) {
      setMessage({ type: "error", text: "Write a reason. The owner will see it." });
      return;
    }
    setBusy(true);
    setMessage({ type: "", text: "" });

    const { error } = await supabase.rpc("review_tool", {
      p_tool_id: selected.id,
      p_approve: approve,
      p_reason: approve ? null : reason.trim(),
    });

    if (error) {
      setMessage({ type: "error", text: error.message });
    } else {
      setMessage({ type: "success", text: approve ? "Listing approved." : "Listing rejected." });
      setSelectedId(null);
      await load();
    }
    setBusy(false);
  }

  return (
    <DashboardLayout>
      <div className="rv-page">
        <h1>Review tool listings</h1>
        <p className="rv-intro">
          Check the photos and ownership document before approving. Buyers see
          approved listings only, and never see the owner's name.
        </p>

        <div className="rv-filters">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              className={filter === f ? "active" : ""}
              onClick={() => setFilter(f)}
            >
              {f === "ALL" ? "All" : TOOL_STATUS_LABELS[f]}
            </button>
          ))}
        </div>

        {message.text && (
          <p className={`rv-message ${message.type}`} role="status">{message.text}</p>
        )}
        {loading && <p role="status">Loading...</p>}

        <div className="rv-layout">
          <ul className="rv-list">
            {visible.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  className={t.id === selectedId ? "selected" : ""}
                  onClick={() => setSelectedId(t.id)}
                >
                  <strong>{t.title}</strong>
                  <span>{owners[t.owner_id] || "Unknown company"}</span>
                  <span>{t.tool_code} · {TOOL_STATUS_LABELS[t.status]}</span>
                </button>
              </li>
            ))}
            {!loading && visible.length === 0 && (
              <li className="rv-empty">Nothing here.</li>
            )}
          </ul>

          {selected ? (
            <section className="rv-detail">
              <h2>{selected.title}</h2>
              <div className="rv-grid">
                <div className="rv-field"><span>Owner</span><strong>{owners[selected.owner_id] || "Unknown"}</strong></div>
                <div className="rv-field"><span>Category</span><strong>{categoryLabel(selected.category)}{selected.subcategory ? ` · ${subcategoryLabel(selected.category, selected.subcategory)}` : ""}</strong></div>
                <div className="rv-field"><span>Listing</span><strong>{selected.listing_type === "lease" ? "For lease" : "For sale"}{selected.declared_value != null ? ` · declared value ₹${Number(selected.declared_value).toLocaleString("en-IN")}` : ""}</strong></div>
                <div className="rv-field"><span>Type</span><strong>{toolTypeLabel(selected.tool_type)}</strong></div>
                <div className="rv-field"><span>Location</span><strong>{[selected.city, selected.state].filter(Boolean).join(", ") || "-"}</strong></div>
                <div className="rv-field"><span>Condition</span><strong>{selected.condition_grade || "-"}</strong></div>
                <div className="rv-field"><span>Shots so far</span><strong>{selected.total_shots}</strong></div>
                <div className="rv-field"><span>Industry</span><strong>{selected.industry || "-"}</strong></div>
                {SPEC_FIELDS.filter((f) => selected.specs?.[f.key]).map((f) => (
                  <div className="rv-field" key={f.key}><span>{f.label}</span><strong>{selected.specs[f.key]}</strong></div>
                ))}
              </div>

              <FormattedText text={selected.description} />

              <h3>Photos</h3>
              <div className="tl-photos">
                {(selected.photos ?? []).map((p) => (
                  <figure key={p.path}>
                    {photoUrls[p.path] ? (
                      <a href={photoUrls[p.path]} target="_blank" rel="noopener noreferrer">
                        <img src={photoUrls[p.path]} alt={p.name || "Tool photo"} />
                      </a>
                    ) : (
                      <span className="tl-meta">Loading...</span>
                    )}
                  </figure>
                ))}
              </div>

              <h3>Ownership document</h3>
              {selected.ownership_proof_path ? (
                <button type="button" className="tl-btn secondary" onClick={openProof}>Open</button>
              ) : (
                <p>None uploaded.</p>
              )}

              {selected.status === "PENDING_REVIEW" ? (
                <>
                  <label className="rv-label" htmlFor="tool-reason">
                    Reason (required to reject, shown to the owner)
                  </label>
                  <textarea
                    id="tool-reason"
                    rows={3}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <div className="rv-actions">
                    <button type="button" className="approve" disabled={busy} onClick={() => decide(true)}>Approve</button>
                    <button type="button" className="reject" disabled={busy} onClick={() => decide(false)}>Reject</button>
                  </div>
                </>
              ) : (
                <p className="rv-hint">
                  Status: {TOOL_STATUS_LABELS[selected.status]}
                  {selected.rejection_reason ? ` - ${selected.rejection_reason}` : ""}
                </p>
              )}
            </section>
          ) : (
            <p className="rv-empty">Select a listing to review.</p>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
