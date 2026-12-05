import { useEffect, useState } from "react";

import DashboardLayout from "../layouts/DashboardLayout";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabaseClient";
import "../Styles/listings.css";

export default function Settings() {
  const { user } = useAuth();
  const [emailOn, setEmailOn] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: "", text: "" });

  useEffect(() => {
    let active = true;
    supabase
      .from("notification_preferences")
      .select("email_enabled")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) console.error("Could not load settings:", error);
        else if (data) setEmailOn(data.email_enabled);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user.id]);

  async function toggle(event) {
    const value = event.target.checked;
    setSaving(true);
    setMessage({ type: "", text: "" });

    const { error } = await supabase.from("notification_preferences").upsert({
      user_id: user.id,
      email_enabled: value,
      updated_at: new Date().toISOString(),
    });

    if (error) {
      setMessage({ type: "error", text: "Could not save. Please try again." });
    } else {
      setEmailOn(value);
      setMessage({ type: "success", text: "Saved." });
    }
    setSaving(false);
  }

  return (
    <DashboardLayout>
      <div className="tl-page">
        <h1>Settings</h1>

        <h2>Email</h2>
        {loading ? (
          <p role="status">Loading...</p>
        ) : (
          <div className="tl-form">
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontWeight: 400 }}>
              <input type="checkbox" checked={emailOn} disabled={saving} onChange={toggle} />
              <span>
                <strong style={{ display: "block" }}>Email me about requests, quotes and orders</strong>
                <span className="tl-hint">
                  Updates always appear under the bell in Takshaya. We will
                  always email you about decisions on your business
                  verification.
                </span>
              </span>
            </label>
            {message.text && <p className={`tl-msg ${message.type}`} role="status">{message.text}</p>}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
