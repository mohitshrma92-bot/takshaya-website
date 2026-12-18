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
  const [lease, setLease] = useState({ owner: "10", takshaya: "5", deposit: "50" });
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
    const l = await supabase.rpc("get_lease_rates");
    if (!l.error && l.data) {
      setLease({ owner: String(l.data.lease_owner_pct), takshaya: String(l.data.lease_takshaya_pct), deposit: String(l.data.lease_deposit_pct) });
    }
  };
  useEffect(() => { load(); }, []);

  const saveLease = async (e) => {
    e.preventDefault();
    const o = Number(lease.owner), t = Number(lease.takshaya), d = Number(lease.deposit);
    if (!(o > 0 && o <= 50 && t >= 0 && t <= 50 && d >= 0 && d <= 100)) {
      setMsg({ type: "error", text: "Owner share 1 to 50, Takshaya share 0 to 50, deposit 0 to 100." });
      return;
    }
    if (!window.confirm(`Lease: owner ${o}%, Takshaya ${t}% of the declared value per month, deposit ${d}%? This applies to lease quotes sent from now on.`)) return;
    setBusy(true); setMsg({ type: "", text: "" });
    const { data, error } = await supabase.rpc("set_lease_rates", { p_owner: o, p_takshaya: t, p_deposit: d });
    setBusy(false);
    if (error) {
      console.error(error);
      setMsg({ type: "error", text: "Could not save the lease rates." });
      return;
    }
    setLease({ owner: String(data.lease_owner_pct), takshaya: String(data.lease_takshaya_pct), deposit: String(data.lease_deposit_pct) });
    setMsg({ type: "success", text: "Lease rates saved." });
  };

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

        {rates && (
          <form className="tl-form" onSubmit={saveLease}>
            <h2>Lease rates</h2>
            <p className="tl-hint">
              Per month, as a percentage of the tool's declared value, charged pro rata by the day. The buyer pays the owner share plus
              the Takshaya share. The owner is settled the owner share. Buyers and owners never see these percentages.
            </p>
            <div className="tl-two">
              <label>Owner share (% per month)
                <input type="number" min="1" max="50" step="0.01" disabled={!canEdit} value={lease.owner} onChange={(e) => setLease((x) => ({ ...x, owner: e.target.value }))} />
              </label>
              <label>Takshaya share (% per month)
                <input type="number" min="0" max="50" step="0.01" disabled={!canEdit} value={lease.takshaya} onChange={(e) => setLease((x) => ({ ...x, takshaya: e.target.value }))} />
              </label>
              <label>Refundable deposit (% of value)
                <input type="number" min="0" max="100" step="0.01" disabled={!canEdit} value={lease.deposit} onChange={(e) => setLease((x) => ({ ...x, deposit: e.target.value }))} />
              </label>
            </div>
            <div className="tl-subcard">
              <strong>Example: declared value {rupees(1000000)}, lease of 20 days</strong>
              <span>Buyer pays {rupees(1000000 * (Number(lease.owner) + Number(lease.takshaya)) / 100 * 20 / 30)}</span>
              <span>Owner is settled {rupees(1000000 * Number(lease.owner) / 100 * 20 / 30)}</span>
              <span>Takshaya keeps {rupees(1000000 * Number(lease.takshaya) / 100 * 20 / 30)}</span>
              <span>Refundable deposit {rupees(1000000 * Number(lease.deposit) / 100)}</span>
            </div>
            {canEdit && (
              <div className="tl-actions">
                <button className="tl-btn" disabled={busy}>{busy ? "Saving..." : "Save lease rates"}</button>
              </div>
            )}
          </form>
        )}
      </div>
    </DashboardLayout>
  );
}
