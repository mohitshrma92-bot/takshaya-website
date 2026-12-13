import {
  Boxes, Cog, Factory, FlaskConical, Gauge, PackageSearch,
  ShieldCheck, Truck, Wrench, ArrowUpRight, ClipboardList,
  BadgeCheck, CircleCheck
} from "lucide-react";

const categories = [
  { icon: Boxes, title: "Moulds & Dies", detail: "Injection, blow, compression and die-casting moulds, press tools and stamping dies, including used and refurbished.", tag: "Core category" },
  { icon: Wrench, title: "Mould Components & Accessories", detail: "Ejector pins, guide pillars, bushes, hot runners, mould bases, inserts and standard parts." },
  { icon: Cog, title: "Industrial Spares & Consumables", detail: "Bearings, motors, hydraulics, electricals, cutting tools, fasteners and other consumables." },
  { icon: Factory, title: "Manufacturing Services & Job Work", detail: "CNC and VMC machining, EDM, tool room, fabrication, moulding job work and surface treatment." },
  { icon: PackageSearch, title: "Industrial Raw Materials", detail: "Tool and alloy steels, stainless and aluminium, engineering plastics, resins and rubber." },
  { icon: Gauge, title: "Machinery & Equipment", detail: "CNC and injection moulding machines, presses, EDM, compressors and auxiliary equipment, new and pre-owned." },
  { icon: FlaskConical, title: "Inspection, Testing & Quality Services", detail: "CMM and tool inspection, material testing, calibration, audits and third-party inspection." },
];

const steps = [
  { n: "01", title: "Share your requirement", text: "Tell us what you need, with specifications, drawings, quantity and delivery location." },
  { n: "02", title: "We source suitable suppliers", text: "Takshaya reviews the requirement and approaches relevant suppliers and service partners." },
  { n: "03", title: "Compare and confirm", text: "Review quotations, lead times and commercial terms before approving an order." },
  { n: "04", title: "Coordinate fulfilment", text: "We help coordinate inspection, dispatch, delivery and transaction closure." },
];

const capabilities = [
  { icon: ClipboardList, title: "Managed RFQ process", text: "One point of coordination for supplier discovery, quotations and follow-ups." },
  { icon: BadgeCheck, title: "Supplier verification", text: "Business and capability checks appropriate to the product or service category." },
  { icon: ShieldCheck, title: "Inspection coordination", text: "Independent inspection and documentation can be arranged where required." },
  { icon: Truck, title: "Delivery arranged", text: "After your order is confirmed we book transport and charge freight separately." },
];

export default function MarketplaceOverview() {
  return (
    <>
      <section className="tk-section tk-categories" id="categories">
        <div className="tk-section-heading">
          <span className="tk-section-kicker">ONE PROCUREMENT DESTINATION</span>
          <h2>Source across your manufacturing needs</h2>
          <p>Start with a product, an asset or a service. If you cannot find it, send us the requirement and our team will help source it.</p>
        </div>
        <div className="tk-category-grid">
          {categories.map(({ icon: Icon, title, detail, tag }) => (
            <a className="tk-category-card" href="#manufacturer" key={title}>
              <div className="tk-category-top">
                <span className="tk-category-icon"><Icon size={22} /></span>
                {tag && <span className="tk-category-tag">{tag}</span>}
              </div>
              <h3>{title}</h3>
              <p>{detail}</p>
              <span className="tk-category-link">Request sourcing <ArrowUpRight size={15} /></span>
            </a>
          ))}
        </div>
        <p className="tk-category-footnote">Availability and fulfilment are confirmed against each requirement. Not every listed category is stocked by Takshaya.</p>
      </section>
      <section className="tk-section tk-managed">
        <div className="tk-managed-copy">
          <span className="tk-section-kicker">MORE THAN A LISTING PLATFORM</span>
          <h2>Procurement support that goes beyond finding a supplier.</h2>
          <p>Takshaya is designed to coordinate the steps between a purchase requirement and successful delivery. The scope of support is agreed for each order.</p>
          <a className="tk-text-link" href="#how-it-works">See how it works <ArrowUpRight size={16} /></a>
        </div>
        <div className="tk-capability-grid">
          {capabilities.map(({ icon: Icon, title, text }) => (
            <article className="tk-capability" key={title}>
              <span className="tk-capability-icon"><Icon size={20} /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="tk-section tk-process" id="how-it-works">
        <div className="tk-section-heading">
          <span className="tk-section-kicker">A CLEARER PROCUREMENT JOURNEY</span>
          <h2>From requirement to delivery</h2>
          <p>A guided process that keeps the buyer, supplier and fulfilment steps connected.</p>
        </div>
        <div className="tk-process-grid">
          {steps.map((step) => (
            <article className="tk-process-card" key={step.n}>
              <span className="tk-process-number">{step.n}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="tk-section tk-audience">
        <div className="tk-audience-card" id="manufacturers">
          <div className="tk-audience-icon"><Factory size={25} /></div>
          <span className="tk-section-kicker">FOR MANUFACTURERS & PROCUREMENT TEAMS</span>
          <h2>Tell us what your factory needs.</h2>
          <p>Share a drawing, part number, product specification or service requirement. Our team will review it and coordinate suitable sourcing options.</p>
          <a className="tk-button tk-button-primary" href="#manufacturer">Post a requirement <ArrowUpRight size={17} /></a>
          <ul>
            <li><CircleCheck size={16} /> One point of contact</li>
            <li><CircleCheck size={16} /> Supplier and quotation coordination</li>
            <li><CircleCheck size={16} /> Optional inspection support</li>
          </ul>
        </div>
        <div className="tk-audience-card tk-audience-supplier" id="suppliers">
          <div className="tk-audience-icon"><Wrench size={25} /></div>
          <span className="tk-section-kicker">FOR SUPPLIERS & SERVICE PARTNERS</span>
          <h2>Make your capabilities easier to discover.</h2>
          <p>Register your business, share the products or services you offer and receive relevant procurement enquiries from manufacturers.</p>
          <a className="tk-button tk-button-light" href="#toolowner">Register as a supplier <ArrowUpRight size={17} /></a>
          <ul>
            <li><CircleCheck size={16} /> Build a business profile</li>
            <li><CircleCheck size={16} /> Showcase products and capabilities</li>
            <li><CircleCheck size={16} /> Respond to relevant enquiries</li>
          </ul>
        </div>
      </section>
    </>
  );
}