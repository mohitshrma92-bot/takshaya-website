import { rupees } from "../../lib/rfqInfo";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { supabase } from "../../lib/supabaseClient";
import { getPhotoUrls } from "../../lib/toolFiles";
import { SPEC_FIELDS, toolTypeLabel } from "../../lib/toolInfo";
import { categoryLabel, isTooling, subcategoryLabel } from "../../lib/categories";
import FormattedText from "../../components/FormattedText";
import "../../Styles/listings.css";

export default function ToolDetails() {
  const { id } = useParams();
  const [tool, setTool] = useState(null);
  const [urls, setUrls] = useState({});
  const [pick, setPick] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase
        .from("marketplace_tools")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (!active) return;
      setTool(data ?? null);
      setLoading(false);
      if (data) {
        const signed = await getPhotoUrls((data.photos ?? []).map((p) => p.path));
        if (active) setUrls(signed);
      }
    })();
    return () => {
      active = false;
    };
  }, [id]);

  const photoList = (tool?.photos ?? []).filter((p) => urls[p.path]);
  const current = photoList.find((p) => p.path === pick) ?? photoList[0];
  const shown = current ? urls[current.path] : null;

  return (
    <DashboardLayout>
      <div className="tl-page">
        <p><Link to="/marketplace">← Marketplace</Link></p>

        {loading && <p role="status">Loading...</p>}
        {!loading && !tool && <p>This tool is no longer available.</p>}

        {tool && (
          <>
            <div className="td-layout">
              <div className="td-gallery">
                {shown ? (
                  <a href={shown} target="_blank" rel="noopener noreferrer">
                    <img className="td-main" src={shown} alt={tool.title} />
                  </a>
                ) : (
                  <div className="td-main td-empty">No photo</div>
                )}
                {photoList.length > 1 && (
                  <div className="td-thumbs">
                    {photoList.map((p) => (
                      <button
                        type="button"
                        key={p.path}
                        className={p.path === (current?.path) ? "active" : ""}
                        onClick={() => setPick(p.path)}
                        aria-label="Show this photo"
                      >
                        <img src={urls[p.path]} alt="" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <aside className="td-summary">
                <h1>{tool.title}</h1>
                <p className="tl-meta">
                  {tool.tool_code} · {categoryLabel(tool.category)}{tool.subcategory ? ` · ${subcategoryLabel(tool.category, tool.subcategory)}` : ""}{tool.category === "moulds_dies" ? ` · ${toolTypeLabel(tool.tool_type)}` : ""}
                  {tool.state ? ` · ${tool.city ? tool.city + ", " : ""}${tool.state}` : ""}
                </p>

                {tool.listing_type === "lease" ? (
                  <p className="tl-note">
                    <strong>For lease.</strong> From {rupees(tool.lease_monthly)} per month, charged pro rata by the day.
                    Refundable security deposit {rupees(tool.lease_deposit)}, returned after the tool is back and inspected. GST and freight are extra.
                  </p>
                ) : (
                  <p className="tl-note"><strong>For sale.</strong> Send an enquiry and verified owners will quote.</p>
                )}

                <dl className="td-specs">
                  <div><dt>Condition</dt><dd>{tool.condition_grade || "-"}</dd></div>
                  {isTooling(tool.category) && <div><dt>Shots so far</dt><dd>{tool.total_shots.toLocaleString("en-IN")}</dd></div>}
                  <div><dt>Industry</dt><dd>{tool.industry || "-"}</dd></div>
                  {SPEC_FIELDS.filter((f) => tool.specs?.[f.key]).map((f) => (
                    <div key={f.key}><dt>{f.label}</dt><dd>{tool.specs[f.key]}</dd></div>
                  ))}
                </dl>

                <Link className="tl-btn td-cta" to={`/rfq/create?tool=${tool.id}`}>
                  Send enquiry
                </Link>
                <p className="tl-hint">The owner's name is shared only after you place an order.</p>
              </aside>
            </div>

            {tool.description && (
              <section className="td-about">
                <h2>About this tool</h2>
                <FormattedText text={tool.description} />
              </section>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
