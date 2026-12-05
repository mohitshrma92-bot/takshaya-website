import { Link } from "react-router-dom";

export default function ToolOwnerForm() {
  return (
    <section id="toolowner" className="tk-form-section">
      <div className="tk-form-inner">
        <div className="tk-form-heading">
          <span className="tk-section-kicker">SUPPLIER REGISTRATION</span>
          <h2>Join the Takshaya supplier network</h2>
          <p>Tell us about your business, products or manufacturing capabilities. Our team will review the information before activating your supplier profile.</p>
          <p>Want to list tooling and receive requests directly? <Link to="/signup">Create a verified account</Link>.</p>
        </div>
        <form className="tk-form" action="https://formsubmit.co/mohitdsharma99@gmail.com" method="POST">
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
            <option>Inspection / logistics / maintenance partner</option>
          </select>
          <input type="text" name="Location" placeholder="Business location" />
          <textarea className="tk-full" name="Products and Capabilities" placeholder="Products, brands, machines, services or capabilities you offer" rows="5" required />
          <button className="tk-full" type="submit">Register as a supplier</button>
        </form>
      </div>
    </section>
  );
}