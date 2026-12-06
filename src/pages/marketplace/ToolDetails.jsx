import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import DashboardLayout from "../../layouts/DashboardLayout";
import { supabase } from "../../lib/supabaseClient";
import { getPhotoUrls } from "../../lib/toolFiles";
import { SPEC_FIELDS, toolTypeLabel } from "../../lib/toolInfo";
import FormattedText from "../../components/FormattedText";
import "../../Styles/listings.css";

export default function ToolDetails() {
  const { id } = useParams();
  const [tool, setTool] = useState(null);
  const [urls, setUrls] = useState({});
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

  return (
    <DashboardLayout>
      <div className="tl-page">
        <p><Link to="/marketplace">← Marketplace</Link></p>

        {loading && <p role="status">Loading...</p>}
        {!loading && !tool && <p>This tool is no longer available.</p>}

        {tool && (
          <>
            <h1>{tool.title}</h1>
            <p className="tl-meta">
              {tool.tool_code} · {toolTypeLabel(tool.tool_type)}
              {tool.state ? ` · ${tool.city ? tool.city + ", " : ""}${tool.state}` : ""}
            </p>

            <div className="tl-photos big">
              {(tool.photos ?? []).map((p) =>
                urls[p.path] ? (
                  <a key={p.path} href={urls[p.path]} target="_blank" rel="noopener noreferrer">
                    <img src={urls[p.path]} alt={tool.title} />
                  </a>
                ) : null
              )}
            </div>

            <div className="rv-grid">
              <div className="rv-field"><span>Condition</span><strong>{tool.condition_grade || "-"}</strong></div>
              <div className="rv-field"><span>Shots so far</span><strong>{tool.total_shots.toLocaleString("en-IN")}</strong></div>
              <div className="rv-field"><span>Industry</span><strong>{tool.industry || "-"}</strong></div>
              {SPEC_FIELDS.filter((f) => tool.specs?.[f.key]).map((f) => (
                <div className="rv-field" key={f.key}><span>{f.label}</span><strong>{tool.specs[f.key]}</strong></div>
              ))}
            </div>

            <FormattedText text={tool.description} />

            <p className="tl-hint">
              The owner's name is shared only after you place an order.
            </p>

            <Link className="tl-btn" to={`/rfq/create?tool=${tool.id}`}>
              Send enquiry
            </Link>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
