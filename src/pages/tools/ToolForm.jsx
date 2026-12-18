import { CATEGORIES, isTooling, subcategoriesOf } from "../../lib/categories";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import { uploadKycDocument, validateKycFile } from "../../lib/kycUpload";
import {
  getPhotoUrls,
  uploadToolPhoto,
  validatePhoto,
} from "../../lib/toolFiles";
import {
  CONDITION_GRADES,
  INDIAN_STATES,
  SPEC_FIELDS,
  TOOL_TYPES,
} from "../../lib/toolInfo";
import "../../Styles/listings.css";

const MAX_PHOTOS = 6;
// Condition and shot count can only be typed in while a listing is a draft;
// afterwards inspections keep them up to date.
const HAND_EDIT = ["DRAFT", "REJECTED"];

const EMPTY = {
  category: "moulds_dies",
  subcategory: "",
  listing_type: "sale",
  declared_value: "",
  tool_type: "injection_mould",
  title: "",
  description: "",
  industry: "",
  city: "",
  state: "",
  condition_grade: "A",
  total_shots: "0",
  specs: {},
  photos: [],
  ownership_proof_path: "",
};

export default function ToolForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const { user } = useAuth();

  const [form, setForm] = useState(EMPTY);
  const [status, setStatus] = useState("DRAFT");
  const [photoUrls, setPhotoUrls] = useState({});
  const [proofName, setProofName] = useState("");
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: "", text: "" });

  useEffect(() => {
    if (!editing) return;
    let active = true;

    (async () => {
      const { data, error } = await supabase
        .from("tools")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (!active) return;

      if (error || !data) {
        setMessage({ type: "error", text: "This listing could not be found." });
        setLoading(false);
        return;
      }

      setStatus(data.status);
      setForm({
        category: data.category ?? "moulds_dies",
        subcategory: data.subcategory ?? "",
        listing_type: data.listing_type ?? "sale",
        declared_value: data.declared_value != null ? String(data.declared_value) : "",
        tool_type: data.tool_type,
        title: data.title ?? "",
        description: data.description ?? "",
        industry: data.industry ?? "",
        city: data.city ?? "",
        state: data.state ?? "",
        condition_grade: data.condition_grade ?? "A",
        total_shots: String(data.total_shots ?? 0),
        specs: data.specs ?? {},
        photos: data.photos ?? [],
        ownership_proof_path: data.ownership_proof_path ?? "",
      });
      setPhotoUrls(await getPhotoUrls((data.photos ?? []).map((p) => p.path)));
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [editing, id]);

  const set = (field) => (event) =>
    setForm((f) => ({ ...f, [field]: event.target.value }));

  const setSpec = (key) => (event) =>
    setForm((f) => ({ ...f, specs: { ...f.specs, [key]: event.target.value } }));

  async function addPhotos(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;

    if (form.photos.length + files.length > MAX_PHOTOS) {
      setMessage({ type: "error", text: `You can add up to ${MAX_PHOTOS} photos.` });
      return;
    }

    const problem = files.map(validatePhoto).find(Boolean);
    if (problem) {
      setMessage({ type: "error", text: problem });
      return;
    }

    setSaving(true);
    setMessage({ type: "", text: "" });
    try {
      const uploaded = [];
      for (const file of files) uploaded.push(await uploadToolPhoto(file));
      setForm((f) => ({ ...f, photos: [...f.photos, ...uploaded] }));
      // Show the chosen files straight away from this browser.
      const previews = {};
      files.forEach((file, i) => {
        previews[uploaded[i].path] = URL.createObjectURL(file);
      });
      setPhotoUrls((u) => ({ ...u, ...previews }));
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
    setSaving(false);
  }

  function removePhoto(path) {
    setForm((f) => ({ ...f, photos: f.photos.filter((p) => p.path !== path) }));
  }

  async function addProof(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const problem = validateKycFile(file);
    if (problem) {
      setMessage({ type: "error", text: problem });
      return;
    }

    setSaving(true);
    setMessage({ type: "", text: "" });
    try {
      const doc = await uploadKycDocument(file, "tool-ownership");
      setForm((f) => ({ ...f, ownership_proof_path: doc.path }));
      setProofName(file.name);
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
    setSaving(false);
  }

  function problemsForSubmit() {
    const list = [];
    if (form.title.trim().length < 3) list.push("Enter a title.");
    if (form.listing_type === "lease" && !(Number(form.declared_value) > 0)) list.push("Enter the declared value of the tool. It is needed to price a lease.");
    if (!form.state) list.push("Choose the state where the tool is kept.");
    if (form.photos.length === 0) list.push("Add at least one photo.");
    if (!form.ownership_proof_path) list.push("Upload an ownership document.");
    return list;
  }

  async function save(submit) {
    setMessage({ type: "", text: "" });

    if (form.title.trim().length < 3) {
      setMessage({ type: "error", text: "Enter a title of at least 3 characters." });
      return;
    }

    if (submit) {
      const problems = problemsForSubmit();
      if (problems.length) {
        setMessage({ type: "error", text: problems.join(" ") });
        return;
      }
    }

    const specs = Object.fromEntries(
      Object.entries(form.specs).filter(([, v]) => String(v).trim() !== "")
    );

    const payload = {
      category: form.category,
      subcategory: form.subcategory || null,
      listing_type: form.listing_type,
      declared_value: form.declared_value === "" ? null : Number(form.declared_value),
      tool_type: isTooling(form.category) ? form.tool_type : "other",
      title: form.title.trim(),
      description: form.description.trim() || null,
      industry: form.industry.trim() || null,
      city: form.city.trim() || null,
      state: form.state || null,
      specs,
      photos: form.photos,
      ownership_proof_path: form.ownership_proof_path || null,
    };

    const canHandEdit = !editing || HAND_EDIT.includes(status);
    if (canHandEdit) {
      payload.condition_grade = form.condition_grade;
      payload.total_shots = Math.max(0, parseInt(form.total_shots, 10) || 0);
    }

    // Drafts and rejected listings move with the buttons; live ones keep
    // their status (the database sends an edited live listing back to review).
    if (!editing || HAND_EDIT.includes(status)) {
      payload.status = submit ? "PENDING_REVIEW" : "DRAFT";
    }

    setSaving(true);

    const request = editing
      ? supabase.from("tools").update(payload).eq("id", id)
      : supabase.from("tools").insert({ ...payload, owner_id: user.id });

    const { error } = await request;
    setSaving(false);

    if (error) {
      setMessage({ type: "error", text: error.message });
      return;
    }

    navigate("/tools", { replace: true });
  }

  const handEdit = !editing || HAND_EDIT.includes(status);
  const draftLike = !editing || HAND_EDIT.includes(status);

  if (loading) {
    return (
      <DashboardLayout>
        <div className="tl-page"><p role="status">Loading...</p></div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="tl-page">
        <p><Link to="/tools">← My tool listings</Link></p>
        <h1>{editing ? "Edit listing" : "List a tool"}</h1>

        {status === "AVAILABLE" && (
          <p className="tl-note">
            This listing is live. If you change the details it goes back for a
            quick check before buyers see it again.
          </p>
        )}

        <form className="tl-form" onSubmit={(e) => e.preventDefault()}>
          <fieldset>
            <legend>About the tool</legend>

            <label>
              Category
              <select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value, subcategory: "" }))}>
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
              <span className="tl-hint">{CATEGORIES.find((c) => c.value === form.category)?.blurb}</span>
            </label>

            <label>
              Listing type
              <select value={form.listing_type} onChange={set("listing_type")}>
                <option value="sale">For sale</option>
                <option value="lease">For lease</option>
              </select>
              <span className="tl-hint">
                {form.listing_type === "lease"
                  ? "Buyers rent this tool for a period and send it back. Takshaya works out the monthly charge and a refundable deposit from the declared value."
                  : "A buyer purchases this tool outright. You send a price when you answer a request."}
              </span>
            </label>
            <label>
              Declared value (₹){form.listing_type === "lease" ? " *" : ""}
              <input type="number" min="1" value={form.declared_value} onChange={set("declared_value")}
                placeholder="What the tool is worth today" />
              <span className="tl-hint">Takshaya checks this when your listing is reviewed. It is not shown to buyers as a number.</span>
            </label>
            <label>
              Sub-category
              <select value={form.subcategory} onChange={set("subcategory")}>
                <option value="">Select (optional)</option>
                {subcategoriesOf(form.category).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>

            {form.category === "moulds_dies" && (
              <label>
                Type
                <select value={form.tool_type} onChange={set("tool_type")}>
                  {TOOL_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </label>
            )}

            <label>
              Title
              <input
                value={form.title}
                onChange={set("title")}
                maxLength={150}
                placeholder="e.g. 4-cavity bottle cap mould"
              />
            </label>

            <label>
              Description
              <textarea
                rows={4}
                value={form.description}
                onChange={set("description")}
                maxLength={4000}
                placeholder="What it makes, condition, last used, anything a buyer should know. Do not include your company name or phone number."
              />
              <span className="tl-hint">Start a new line for each point. Begin a line with "-" for a bullet point.</span>
            </label>

            <label>
              Industry it serves
              <input
                value={form.industry}
                onChange={set("industry")}
                maxLength={100}
                placeholder="e.g. Automotive, Packaging"
              />
            </label>
          </fieldset>

          {isTooling(form.category) && (
          <fieldset>
            <legend>Specifications (optional)</legend>
            <div className="tl-two">
              {SPEC_FIELDS.map((field) => (
                <label key={field.key}>
                  {field.label}
                  <input
                    value={form.specs[field.key] ?? ""}
                    onChange={setSpec(field.key)}
                    maxLength={100}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          )}

          <fieldset>
            <legend>Where it is kept</legend>
            <div className="tl-two">
              <label>
                City
                <input value={form.city} onChange={set("city")} maxLength={100} />
              </label>
              <label>
                State
                <select value={form.state} onChange={set("state")}>
                  <option value="">Choose...</option>
                  {INDIAN_STATES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>

          <fieldset>
            <legend>Condition</legend>
            {handEdit ? (
              <div className="tl-two">
                <label>
                  Condition grade
                  <select value={form.condition_grade} onChange={set("condition_grade")}>
                    {CONDITION_GRADES.map((g) => (
                      <option key={g.value} value={g.value}>{g.label}</option>
                    ))}
                  </select>
                </label>
                {isTooling(form.category) && (
                <label>
                  Shots made so far
                  <input
                    type="number"
                    min="0"
                    value={form.total_shots}
                    onChange={set("total_shots")}
                  />
                </label>
                )}
              </div>
            ) : (
              <p className="tl-hint">
                Condition and shot count are updated by inspections after each
                order, so they cannot be edited here.
              </p>
            )}
          </fieldset>

          <fieldset>
            <legend>Photos ({form.photos.length}/{MAX_PHOTOS})</legend>
            <p className="tl-hint">
              Clear photos of the tool, cavity and any nameplate. Cover
              company logos or names.
            </p>
            <div className="tl-photos">
              {form.photos.map((p) => (
                <figure key={p.path}>
                  {photoUrls[p.path] ? (
                    <img src={photoUrls[p.path]} alt={p.name || "Tool photo"} />
                  ) : (
                    <div className="tl-meta">{p.name || "Photo"}</div>
                  )}
                  <button type="button" onClick={() => removePhoto(p.path)}>Remove</button>
                </figure>
              ))}
            </div>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={saving || form.photos.length >= MAX_PHOTOS}
              onChange={addPhotos}
            />
          </fieldset>

          <fieldset>
            <legend>Proof that you own it</legend>
            <p className="tl-hint">
              Invoice, purchase order or tool-ownership agreement (PDF, JPG or
              PNG, up to 2 MB). Only our team sees this.
            </p>
            {form.ownership_proof_path && (
              <p className="tl-meta">Uploaded{proofName ? `: ${proofName}` : ""}</p>
            )}
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              disabled={saving}
              onChange={addProof}
            />
          </fieldset>

          {message.text && (
            <p className={`tl-msg ${message.type}`} role="alert">{message.text}</p>
          )}

          <div className="tl-actions">
            {draftLike ? (
              <>
                <button type="button" className="tl-btn secondary" disabled={saving} onClick={() => save(false)}>
                  Save as draft
                </button>
                <button type="button" className="tl-btn" disabled={saving} onClick={() => save(true)}>
                  Submit for review
                </button>
              </>
            ) : (
              <button type="button" className="tl-btn" disabled={saving} onClick={() => save(false)}>
                Save changes
              </button>
            )}
          </div>
        </form>
      </div>
    </DashboardLayout>
  );
}
