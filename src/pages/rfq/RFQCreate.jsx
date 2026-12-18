import { CATEGORIES, subcategoriesOf } from "../../lib/categories";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import { uploadRfqFile, validateRfqFile } from "../../lib/rfqFiles";
import { INDIAN_STATES, TOOL_TYPES } from "../../lib/toolInfo";
import "../../Styles/listings.css";

/*
 * Raise a tooling request. With ?tool=<id> it is a direct enquiry to one
 * listing; without it, every matching verified owner can send a quote.
 */

export default function RFQCreate() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const toolId = params.get("tool");

  const [target, setTarget] = useState(null);
  const [form, setForm] = useState({
    title: "",
    requirement: "",
    category: "moulds_dies",
    subcategory: "",
    deal_type: "sale",
    lease_days: "",
    tool_type: "",
    industry: "",
    quantity: "",
    annual_volume: "",
    preferred_state: "",
    needed_by: "",
  });
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!toolId) return;
    let active = true;
    supabase
      .from("marketplace_tools")
      .select("id, title, tool_code, category, subcategory, tool_type, listing_type")
      .eq("id", toolId)
      .maybeSingle()
      .then(({ data }) => {
        if (!active) return;
        setTarget(data ?? null);
        if (data) {
          setForm((f) => ({ ...f, title: f.title || `Enquiry: ${data.title}`, category: data.category, subcategory: data.subcategory ?? "", tool_type: data.tool_type, deal_type: data.listing_type ?? "sale" }));
        }
      });
    return () => {
      active = false;
    };
  }, [toolId]);

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    setMessage("");

    if (form.title.trim().length < 3) return setMessage("Enter a short title.");
    if (form.requirement.trim().length < 10)
      return setMessage("Describe what you need in at least 10 characters.");
    if (toolId && !target) return setMessage("That listing is no longer available.");
    const days = parseInt(form.lease_days, 10);
    if (form.deal_type === "lease" && !(days >= 1 && days <= 365))
      return setMessage("Enter how many days you need the tool for (1 to 365).");

    const problem = validateRfqFile(file);
    if (problem) return setMessage(problem);

    setSaving(true);
    try {
      const drawing_path = file ? await uploadRfqFile(file) : null;

      const { error } = await supabase.from("rfqs").insert({
        buyer_id: user.id,
        target_tool_id: target ? target.id : null,
        title: form.title.trim(),
        requirement: form.requirement.trim(),
        category: form.category,
        subcategory: form.subcategory || null,
        deal_type: form.deal_type,
        lease_days: form.deal_type === "lease" ? days : null,
        tool_type: form.category === "moulds_dies" ? form.tool_type || null : null,
        industry: form.industry.trim() || null,
        quantity: form.quantity.trim() || null,
        annual_volume: form.annual_volume.trim() || null,
        preferred_state: form.preferred_state || null,
        needed_by: form.needed_by || null,
        drawing_path,
      });

      if (error) throw new Error(error.message);
      navigate("/rfqs", { replace: true });
    } catch (err) {
      setMessage(err.message);
      setSaving(false);
    }
  }

  return (
    <DashboardLayout>
      <div className="tl-page">
        <p><Link to="/marketplace">← Marketplace</Link></p>
        <h1>{target ? "Send an enquiry" : "Request a tool"}</h1>

        {target ? (
          <p className="tl-note">
            This enquiry goes only to the owner of {target.tool_code} ({target.title}).
          </p>
        ) : (
          <p className="rv-intro">
            Describe what you need. Verified owners with a matching tool can
            send you a quote. They will not see your company name.
          </p>
        )}

        <form className="tl-form" onSubmit={submit}>
          <fieldset>
            <legend>What you need</legend>
            <label>
              Title
              <input value={form.title} onChange={set("title")} maxLength={150} placeholder="e.g. 2-cavity blow mould for 1 L bottle" />
            </label>
            <label>
              Details
              <textarea rows={5} value={form.requirement} onChange={set("requirement")} maxLength={4000}
                placeholder="Part, material, size, machine you will run it on, how long you need it." />
            </label>
            {!target && (
              <label>
                I want to
                <select value={form.deal_type} onChange={(e) => setForm((f) => ({ ...f, deal_type: e.target.value }))}>
                  <option value="sale">Buy it</option>
                  <option value="lease">Lease it for a period</option>
                </select>
              </label>
            )}
            {form.deal_type === "lease" && (
              <label>
                Lease period (days)
                <input type="number" min="1" max="365" value={form.lease_days} onChange={set("lease_days")} placeholder="e.g. 20" />
                <span className="tl-hint">The charge is worked out by the day. A refundable security deposit is taken for the lease and returned after the tool comes back and is inspected.</span>
              </label>
            )}
            {!target && (
              <label>
                Category
                <select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value, subcategory: "", tool_type: "" }))}>
                  {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
                <span className="tl-hint">{CATEGORIES.find((c) => c.value === form.category)?.blurb}</span>
              </label>
            )}
            {!target && (
              <label>
                Sub-category
                <select value={form.subcategory} onChange={(e) => setForm((f) => ({ ...f, subcategory: e.target.value }))}>
                  <option value="">Select (optional)</option>
                  {subcategoriesOf(form.category).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </label>
            )}
            {!target && form.category === "moulds_dies" && (
              <label>
                Tool type
                <select value={form.tool_type} onChange={set("tool_type")}>
                  <option value="">Not sure</option>
                  {TOOL_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </label>
            )}
            <div className="tl-two">
              <label>Industry<input value={form.industry} onChange={set("industry")} maxLength={100} /></label>
              <label>Quantity of tools<input value={form.quantity} onChange={set("quantity")} maxLength={100} placeholder="e.g. 1" /></label>
              <label>Expected volume<input value={form.annual_volume} onChange={set("annual_volume")} maxLength={100} placeholder="e.g. 50,000 parts" /></label>
              <label>Needed by<input type="date" value={form.needed_by} onChange={set("needed_by")} /></label>
            </div>
            {!target && (
              <label>
                Preferred state
                <select value={form.preferred_state} onChange={set("preferred_state")}>
                  <option value="">Anywhere</option>
                  {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
            )}
          </fieldset>

          <fieldset>
            <legend>Drawing (optional)</legend>
            <p className="tl-hint">PDF, JPG or PNG, up to 10 MB. Only owners who can quote will see it.</p>
            <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </fieldset>

          {message && <p className="tl-msg error" role="alert">{message}</p>}

          <div className="tl-actions">
            <button className="tl-btn" type="submit" disabled={saving}>
              {saving ? "Sending..." : "Send request"}
            </button>
          </div>
        </form>
      </div>
    </DashboardLayout>
  );
}
