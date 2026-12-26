import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import logo from "../assets/logo/takshaya-logo.png";
import "../Styles/marketplace-home.css";

export default function Navbar() {
  const { session } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  return (
    <header className="tk-nav">
      <div className="tk-nav-inner">
        <Link to="/" className="tk-brand" aria-label="Takshaya home" onClick={closeMenu}>
          <img src={logo} alt="Takshaya" />
        </Link>
        <button type="button" className="tk-menu-toggle"
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
        <nav className={`tk-nav-links ${menuOpen ? "is-open" : ""}`} aria-label="Main navigation">
          <Link to="/#categories" onClick={closeMenu}>Categories</Link>
          <Link to="/#how-it-works" onClick={closeMenu}>How it works</Link>
          <Link to="/#manufacturers" onClick={closeMenu}>For manufacturers</Link>
          <Link to="/#suppliers" onClick={closeMenu}>For suppliers</Link>
          {!session && <Link to="/login" className="tk-nav-login-mobile" onClick={closeMenu}>Log in</Link>}
        </nav>
        <div className="tk-nav-actions">
          {session ? (
            <Link to="/dashboard" className="tk-nav-cta">Dashboard <ArrowUpRight size={16} /></Link>
          ) : (
            <>
              <Link to="/login" className="tk-login">Log in</Link>
              <Link to="/signup" className="tk-nav-cta">Get started <ArrowUpRight size={16} /></Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}