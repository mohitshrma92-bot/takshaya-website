import { Link } from "react-router-dom";

export default function ManufacturerForm() {
  return (
    <section id="manufacturer" className="tk-form-section">
      <div className="tk-form-inner">
        <div className="tk-form-heading">
          <span className="tk-section-kicker">BUYER ENQUIRY</span>
          <h2>What does your factory need?</h2>
          <p>Share your requirement. Takshaya will review it and coordinate with relevant suppliers. Please do not include confidential drawings until a secure sharing process has been agreed.</p>
          <p>Prefer to track your requirement online? <Link to="/signup">Create a verified account</Link>.</p>
        </div>
        <form className="tk-form" action="https://formsubmit.co/mohitdsharma99@gmail.com" method="POST">
          <input type="hidden" name="_captcha" value="false" />
          <input type="hidden" name="_subject" value="New Procurement Requirement - Takshaya" />
          <input type="hidden" name="_template" value="table" />
          <input type="text" name="Company Name" placeholder="Company name" required />
          <input type="text" name="Contact Person" placeholder="Contact person" required />
          <input type="email" name="Business Email" placeholder="Business email" required />
          <input type="tel" name="Mobile Number" placeholder="Mobile number" required />
          <select className="tk-full" name="Requirement Category" defaultValue="" required>
            <option value="" disabled>Select requirement category</option>
            <option>Moulds and dies</option>
            <option>Industrial spare parts</option>
            <option>Mould components</option>
            <option>Manufacturing services / job work</option>
            <option>Raw materials</option>
            <option>Machinery and equipment</option>
            <option>Inspection, maintenance or repair</option>
            <option>Logistics or other factory requirement</option>
          </select>
          <input type="text" name="Quantity and Delivery Location" placeholder="Quantity and delivery location" />
          <textarea className="tk-full" name="Requirement Details" placeholder="Describe the product, specification, part number, service or delivery requirement" rows="5" required />
          <button className="tk-full" type="submit">Submit procurement requirement</button>
        </form>
      </div>
    </section>
  );
}