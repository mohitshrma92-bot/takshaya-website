import { ArrowRight, CheckCircle2, Search, ShieldCheck, Truck } from "lucide-react";
import { Link } from "react-router-dom";
import heroImage from "../assets/hero/hero.png";

export default function Hero() {
  return (
    <section id="home" className="tk-hero">
      <div className="tk-hero-grid">
        <div className="tk-hero-copy">
          <div className="tk-eyebrow">
            <span className="tk-eyebrow-dot" />
            MANUFACTURING PROCUREMENT, SIMPLIFIED
          </div>

          <h1>
            Everything your factory needs.
            <span> Sourced with confidence.</span>
          </h1>

          <p className="tk-hero-description">
            Source moulds and dies, industrial spares, raw materials and
            manufacturing services through one managed procurement partner.
            Takshaya helps you find the right supplier and coordinate the
            journey from requirement to delivery.
          </p>

          <div className="tk-hero-actions">
            <a href="#manufacturer" className="tk-button tk-button-primary">
              Post a requirement <ArrowRight size={18} />
            </a>
            <a href="#categories" className="tk-button tk-button-secondary">
              Explore categories
            </a>
          </div>

          <div className="tk-hero-assurances">
            <span><CheckCircle2 size={16} /> Supplier discovery</span>
            <span><ShieldCheck size={16} /> Verification support</span>
            <span><Truck size={16} /> Fulfilment coordination</span>
          </div>
        </div>

        <div className="tk-hero-visual">
          <img src={heroImage} alt="Connected manufacturing, tooling and industrial procurement" />
          <div className="tk-hero-note tk-hero-note-top">
            <span className="tk-note-icon"><Search size={17} /></span>
            <span><strong>One requirement</strong><small>Multiple supplier options</small></span>
          </div>
          <div className="tk-hero-note tk-hero-note-bottom">
            <span className="tk-note-check"><CheckCircle2 size={18} /></span>
            <span><strong>From sourcing to delivery</strong><small>Coordinated by Takshaya</small></span>
          </div>
        </div>
      </div>
      <div className="tk-hero-bottomline">
        <span>TOOLING</span><i />
        <span>INDUSTRIAL PRODUCTS</span><i />
        <span>MANUFACTURING SERVICES</span><i />
        <span>FACTORY PROCUREMENT</span>
      </div>
    </section>
  );
}