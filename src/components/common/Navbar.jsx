import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import "./Navbar.css";
import SideMenu from "./SideMenu";
import DealerLoginLink from "./DealerLoginLink";
import useScrolled from "../../hooks/useScrolled";
import { productLinks, primaryLinks } from "../../data/navigation";

const SCROLL_THRESHOLD = 40;
const DESKTOP_QUERY = "(min-width: 960px)";

const linkClass = ({ isActive }) => `nav-link${isActive ? " is-active" : ""}`;

const Navbar = () => {
  const { pathname } = useLocation();
  const isHome = pathname === "/";

  // Shared hook: rAF-throttled, passive listener (replaces the inline effect)
  const scrolled = useScrolled(SCROLL_THRESHOLD);

  const [menuOpen, setMenuOpen] = useState(false);
  const [productsOpen, setProductsOpen] = useState(false);

  const toggleRef = useRef(null);
  const dropdownRef = useRef(null);

  // If the viewport grows to desktop while the drawer is open, close it.
  // (Otherwise the hamburger disappears and the page stays scroll-locked.)
  useEffect(() => {
    const mql = window.matchMedia(DESKTOP_QUERY);
    const onChange = (e) => {
      if (e.matches) setMenuOpen(false);
    };
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  // Close the Products dropdown on outside click or Escape
  useEffect(() => {
    if (!productsOpen) return;

    const onPointerDown = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setProductsOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setProductsOpen(false);
        dropdownRef.current?.querySelector("button")?.focus();
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [productsOpen]);

  // Close drawer and return focus to the menu button
  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    toggleRef.current?.focus();
  }, []);

  // Close drawer after navigating (do not steal focus)
  const closeMenuOnNavigate = useCallback(() => setMenuOpen(false), []);

  // Hover opens the dropdown for mouse users only; touch and keyboard use click
  const onPointerEnter = (e) => {
    if (e.pointerType === "mouse") setProductsOpen(true);
  };
  const onPointerLeave = (e) => {
    if (e.pointerType === "mouse") setProductsOpen(false);
  };
  const onBlur = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setProductsOpen(false);
  };

  const overlay = isHome && !scrolled;
  const inCatalogue = pathname.startsWith("/catalogue");

  return (
    <>
      <header
        className={`navbar${overlay ? " navbar--overlay" : ""}${scrolled ? " is-scrolled" : ""}`}
      >
        <div className="navbar-inner">
          <button
            ref={toggleRef}
            type="button"
            className="navbar-toggle"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            onClick={() => setMenuOpen(true)}
          >
            <span className="navbar-toggle-bars" aria-hidden="true" />
          </button>

          <Link to="/" className="navbar-logo" aria-label="PRV home">
            <span className="navbar-logo-text">PRV</span>
          </Link>

          <nav className="navbar-links" aria-label="Primary">
            <div
              className="nav-dropdown"
              ref={dropdownRef}
              onPointerEnter={onPointerEnter}
              onPointerLeave={onPointerLeave}
              onBlur={onBlur}
            >
              <button
                type="button"
                className={`nav-link nav-dropdown-trigger${inCatalogue ? " is-active" : ""}`}
                aria-expanded={productsOpen}
                aria-controls="products-menu"
                onClick={() => setProductsOpen((v) => !v)}
              >
                Products
                <span className="nav-chevron" aria-hidden="true" />
              </button>

              <div
                id="products-menu"
                className={`nav-panel${productsOpen ? " open" : ""}`}
              >
                <ul className="nav-panel-inner">
                  {productLinks.map((item) => (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        className={({ isActive }) =>
                          `nav-panel-link${isActive ? " is-active" : ""}`
                        }
                        onClick={() => setProductsOpen(false)}
                      >
                        {item.label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {primaryLinks.map((item) => (
              <NavLink key={item.to} to={item.to} className={linkClass}>
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="navbar-actions">
            <DealerLoginLink className="nav-link navbar-login" />
            <Link
              to="/dealer"
              className="btn btn--primary navbar-cta"
              aria-label="Find a Dealer"
            >
              <span className="cta-long" aria-hidden="true">Find a Dealer</span>
              <span className="cta-short" aria-hidden="true">Dealers</span>
            </Link>
          </div>
        </div>
      </header>

      <SideMenu
        open={menuOpen}
        onClose={closeMenu}
        onNavigate={closeMenuOnNavigate}
      />
    </>
  );
};

export default Navbar;
