import { useState } from "react";

import { sendEnquiry } from "../lib/formSubmit";

export default function ManufacturerForm() {
  const [state, setState] = useState("idle");

  async function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setState("sending");
    const { ok } = await sendEnquiry(form);
    if (ok) {
      form.reset();
      setState("sent");
    } else {
      setState("error");
    }
  }

  return (
    <section id="manufacturer" className="tk-form-section">
      <div className="tk-form-inner">
        <div className="tk-form-heading">
          <span className="tk-section-kicker">BUYER ENQUIRY</span>
          <h2>What does your factory need?</h2>
          <p>Share your requirement. Takshaya will review it and coordinate with relevant suppliers. Please do not include confidential drawings until a secure sharing process has been agreed.</p>
        </div>
        <form className="tk-form" onSubmit={handleSubmit}>
          <input type="hidden" name="_captcha" value="false" />
          <input type="hidden" name="_subject" value="New Procurement Requirement - Takshaya" />
          <input type="hidden" name="_template" value="table" />
          <input type="text" name="Company Name" placeholder="Company name" required />
          <input type="text" name="Contact Person" placeholder="Contact person" required />
          <input type="email" name="Business Email" placeholder="Business email" required />
          <input type="tel" name="Mobile Number" placeholder="Mobile number" required />
          <select className="tk-full" name="Requirement Category" defaultValue="" required>
            <option value="" disabled>Select requirement category</option>
            <option>Moulds & Dies</option>
            <option>Mould Components & Accessories</option>
            <option>Industrial Spares & Consumables</option>
            <option>Manufacturing Services & Job Work</option>
            <option>Industrial Raw Materials</option>
            <option>Machinery & Equipment</option>
            <option>Inspection, Testing & Quality Services</option>
            <option>Other factory requirement</option>
          </select>
          <input className="tk-full" type="text" name="Quantity and Delivery Location" placeholder="Quantity and delivery location" />
          <textarea className="tk-full" name="Requirement Details" placeholder="Describe the product, specification, part number, service or delivery requirement" rows="5" required />
          <button className="tk-full" type="submit" disabled={state === "sending"}>{state === "sending" ? "Sending..." : "Submit procurement requirement"}</button>
          {state === "sent" && <p className="tk-full" role="status" style={{ color: "#0a7a3d", margin: 0 }}>Thank you. Your requirement has been received. Our team will review it and get back to you.</p>}
          {state === "error" && <p className="tk-full" role="alert" style={{ color: "#b42318", margin: 0 }}>We could not send this just now. Please try again, or email support@takshaya.com.</p>}
        </form>
      </div>
    </section>
  );
}