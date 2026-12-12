import { useEffect, useState } from "react";

import DashboardLayout from "../../layouts/DashboardLayout";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabaseClient";
import { rupees } from "../../lib/rfqInfo";
import "../../Styles/listings.css";

export default function FeeSettings() {
  const { staffRole } = useAuth();
  const canEdit = staffRole === "platform_admin";
  const [rates, setRates] = useState(null);
  const [buyer, setBuyer] = useState("");
  const [supplier, setSupplier] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ type: "", text: "" });

  const load = async () => {
    const { data, error } = await supabase.rpc("get_fee_rates");
    if (error) {
      console.error(error);
      setMsg({ type: "error", text: "Could not load the rates." });
      return;
    }
    setRates(data);
    setBuyer(String(data.buyer_fee_pct));
    setSupplier(String(data.supplier_fee_pct));
  };
  useEffect(() => { load(); }, []);

  const save = async (e) => {
    e.preventDefault();
    const b = Number(buyer), s = Number(supplier);
    if (!(b >= 0 && b <= 20 && s >= 0 && s <= 20)) {
      setMsg({ type: "error", text: "Each rate must be between 0 and 20." });
      return;
    }
    if (!window.confirm(`Set the buyer fee to ${b}% and the seller fee to ${s}%? This applies to quotes sent from now on.`)) return;
    setBusy(true); setMsg({ type: "", text: "" });
    const { data, error } = await supabase.rpc("set_fee_rates", { p_buyer: b, p_supplier: s });
    setBusy(false);
    if (error) {
      console.error(error);
      setMsg({ type: "error", text: "Could not save the rates." });
      return;
    }
    setRates(data);
    setBuyer(String(data.buyer_fee_pct));
    setSupplier(String(data.supplier_fee_pct));
    setMsg({ type: "success", text: "Rates saved." });
  };

  const b = Number(buyer) || 0, s = Number(supplier) || 0;
  const example = 100000;

  return (
    <DashboardLayout>
      <div className="tl-page">
        <h1>Fee rates</h1>
        <p className="tl-hint">
          Takshaya adds the buyer fee to a seller's quote, and deducts the seller fee when settling the seller.
          Buyers and sellers never see these rates. A change applies to quotes sent from now on. Quotes already
          sent and orders already placed keep the rates they were made with.
        </p>
        {msg.text && <p className={`tl-msg ${msg.type}`}>{msg.text}</p>}
        {!rates && !msg.text && <p role="status">Loading...</p>}

        {rates && (
          <form className="tl-form" onSubmit={save}>
            <div className="tl-two">
              <label>Buyer fee (%)
                <input type="number" min="0" max="20" step="0.01" disabled={!canEdit} value={buyer} onChange={(e) => setBuyer(e.target.value)} />
                <span className="tl-hint">Added to the seller's quote</span>
              </label>
              <label>Seller fee (%)
                <input type="number" min="0" max="20" step="0.01" disabled={!canEdit} value={supplier} onChange={(e) => setSupplier(e.target.value)} />
                <span className="tl-hint">Deducted from the seller's settlement</span>
              </label>
            </div>

            <div className="tl-subcard">
              <strong>Example: seller quotes {rupees(example)}</strong>
              <span>Buyer pays {rupees(example * (1 + b / 100))}</span>
              <span>Seller is settled {rupees(example * (1 - s / 100))}</span>
              <span>Takshaya keeps {rupees(example * (b + s) / 100)}</span>
            </div>

            {canEdit ? (
              <div className="tl-actions">
                <button className="tl-btn" disabled={busy}>{busy ? "Saving..." : "Save rates"}</button>
              </div>
            ) : (
              <p className="tl-hint">Only a platform admin can change the rates.</p>
            )}
            {rates.last_changed_at && (
              <p className="tl-hint">Last changed {new Date(rates.last_changed_at).toLocaleString("en-IN")}.</p>
            )}
          </form>
        )}
      </div>
    </DashboardLayout>
  );
}
