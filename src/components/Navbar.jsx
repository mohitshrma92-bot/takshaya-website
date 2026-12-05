import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Menu, X } from "lucide-react";
import logo from "../assets/logo/takshaya-logo.png";

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);

  const closeMenu = () => setMenuOpen(false);

  return (
    <header className="tk-nav">
      <div className="tk-nav-inner">
        <Link to="/" className="tk-brand" aria-label="Takshaya home" onClick={closeMenu}>
          <img src={logo} alt="Takshaya" />
        </Link>

        <button
          type="button"
          className="tk-menu-toggle"
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>

        <nav className={`tk-nav-links ${menuOpen ? "is-open" : ""}`} aria-label="Main navigation">
          <a href="#categories" onClick={closeMenu}>Categories</a>
          <a href="#how-it-works" onClick={closeMenu}>How it works</a>
          <a href="#manufacturers" onClick={closeMenu}>For manufacturers</a>
          <a href="#suppliers" onClick={closeMenu}>For suppliers</a>
        </nav>

        <div className="tk-nav-actions">
          <Link to="/login" className="tk-login">Log in</Link>
          <Link to="/signup" className="tk-nav-cta">
            Get started <ArrowUpRight size={16} />
          </Link>
        </div>
      </div>
    </header>
  );
}