import { useState } from "react";

import { sendEnquiry } from "../lib/formSubmit";

export default function ToolOwnerForm() {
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
    <section id="toolowner" className="tk-form-section">
      <div className="tk-form-inner">
        <div className="tk-form-heading">
          <span className="tk-section-kicker">SUPPLIER REGISTRATION</span>
          <h2>Join the Takshaya supplier network</h2>
          <p>Tell us about your business, products or manufacturing capabilities. Our team will review the information before activating your supplier profile.</p>
        </div>
        <form className="tk-form" onSubmit={handleSubmit}>
          <input type="hidden" name="_captcha" value="false" />
          <input type="hidden" name="_template" value="table" />
          <input type="hidden" name="_subject" value="New Supplier Registration - Takshaya" />
          <input type="text" name="Company Name" placeholder="Company / business name" required />
          <input type="text" name="Contact Person" placeholder="Contact person" required />
          <input type="email" name="Business Email" placeholder="Business email" required />
          <input type="tel" name="Mobile Number" placeholder="Mobile number" required />
          <select className="tk-full" name="Supplier Type" defaultValue="" required>
            <option value="" disabled>Select your business type</option>
            <option>Manufacturer</option>
            <option>Industrial distributor / trader</option>
            <option>Tool room</option>
            <option>Manufacturing service provider</option>
            <option>Inspection / maintenance partner</option>
          </select>
          <input className="tk-full" type="text" name="Location" placeholder="Business location" />
          <textarea className="tk-full" name="Products and Capabilities" placeholder="Products, brands, machines, services or capabilities you offer" rows="5" required />
          <button className="tk-full" type="submit" disabled={state === "sending"}>{state === "sending" ? "Sending..." : "Register as a supplier"}</button>
          {state === "sent" && <p className="tk-full" role="status" style={{ color: "#0a7a3d", margin: 0 }}>Thank you. Your details have been received. Our team will review them before activating your supplier profile.</p>}
          {state === "error" && <p className="tk-full" role="alert" style={{ color: "#b42318", margin: 0 }}>We could not send this just now. Please try again, or email support@takshaya.com.</p>}
        </form>
      </div>
    </section>
  );
}