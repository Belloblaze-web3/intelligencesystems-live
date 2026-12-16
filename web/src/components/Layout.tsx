import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { useSession, useToast } from '../contexts';
import { staff } from '../lib/format';
import { Avatar } from './ui';
import { BrandLockup } from './Logo';
import type { MetaDto } from '@shared/api';

export function Brand() {
  return (
    <Link className="brand" to="/">
      <BrandLockup />
    </Link>
  );
}
export function Layout() {
  const { user, logout } = useSession();
  const { toast, apiError } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobile, setMobile] = useState(false);
  const [account, setAccount] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<MetaDto>('/meta'), staleTime: 300_000 });
  // Close menus after a route change (intentional state reset on navigation).
  useEffect(() => {
    // Intentional: close menus when the route changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMobile(false);
    setAccount(false);
  }, [location.pathname]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobile(false);
        setAccount(false);
      }
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, []);
  const signOut = async () => {
    try {
      await logout();
      toast('You are signed out.');
      navigate('/');
    } catch (error) {
      apiError(error);
    }
  };
  return (
    <div className="app-shell">
      {meta.data?.contentBeta && (
        <div className="beta-banner">
          <span aria-hidden="true">✦</span> Learning content is in review; help us improve it by sending{' '}
          <Link to={user ? '/dashboard#feedback' : '/programs'}>feedback</Link>.
        </div>
      )}
      <header className="site-header">
        <Brand />
        <button
          className="mobile-menu"
          type="button"
          aria-label="Toggle navigation"
          aria-expanded={mobile}
          aria-controls="primaryNav"
          onClick={() => setMobile(!mobile)}
        >
          <span />
          <span />
          <span />
        </button>
        <nav
          id="primaryNav"
          className={`primary-nav ${mobile ? 'open' : ''}`}
          aria-label="Primary navigation"
        >
          <NavLink to="/programs">Curriculum</NavLink>
          <NavLink to="/store">Store</NavLink>
          <NavLink to="/credentials">Credentials</NavLink>
          <NavLink to="/cohorts">Cohorts</NavLink>
          <NavLink to="/internships">Internships</NavLink>
          <NavLink to="/for-employers">For employers</NavLink>
          <NavLink to="/pricing">Pricing</NavLink>
          {user && (
            <NavLink className="mobile-only" to="/dashboard">
              My learning
            </NavLink>
          )}
          {staff(user?.role) && (
            <NavLink className="mobile-only" to="/admin">
              Staff workspace
            </NavLink>
          )}
        </nav>
        <div className="header-actions" ref={menuRef}>
          {user ? (
            <div className="account-menu">
              <button
                type="button"
                className="account-trigger"
                aria-label={`Account menu for ${user.name}`}
                aria-expanded={account}
                aria-controls="accountDropdown"
                onClick={() => setAccount(!account)}
              >
                <Avatar name={user.name} size={34} />
                <span className="account-name">{user.name.split(' ')[0]}</span>
                <span aria-hidden="true">⌄</span>
              </button>
              {account && (
                <div className="dropdown" id="accountDropdown">
                  <div className="dropdown-account">
                    <strong>{user.name}</strong>
                    <small>{user.email}</small>
                  </div>
                  <Link to="/dashboard">Learning dashboard</Link>
                  <Link to="/credentials">My credentials</Link>
                  <Link to="/pro">Billing &amp; plan</Link>
                  <Link to="/employer">Employer workspace</Link>
                  {staff(user.role) && <Link to="/admin">Staff workspace</Link>}
                  <button type="button" onClick={() => void signOut()}>
                    Sign out <span aria-hidden="true">↗</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <Link className="login-link" to="/login">
                Log in
              </Link>
              <Link className="button button-outline button-small" to="/register">
                Start learning
              </Link>
            </>
          )}
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="footer-main">
          <div>
            <Brand />
            <p>Practical systems thinking for the next generation of builders.</p>
            <a href="mailto:internships@intelligencesystems.in">internships@intelligencesystems.in</a>
          </div>
          <nav aria-label="Academy information">
            <h2>Academy</h2>
            <Link to="/programs">Explore curriculum</Link>
            <Link to="/store">Academy store (Selar)</Link>
            <Link to="/unlock">Unlock a Selar purchase</Link>
            <Link to="/credentials">Credentials &amp; badges</Link>
            <Link to="/cohorts">Mentor-led cohorts</Link>
            <Link to="/pricing">Pricing</Link>
            <Link to="/internships">Internship board</Link>
            <Link to="/for-employers">For employers &amp; sponsors</Link>
            <Link to="/verify">Verify a credential</Link>
            <Link to="/policies">Learning & credential policies</Link>
          </nav>
          <nav aria-label="Legal information">
            <h2>Information</h2>
            <Link to="/terms">Terms of Service</Link>
            <Link to="/privacy">Privacy Policy</Link>
            <Link to="/refunds">Refund Policy</Link>
            <Link to="/accessibility">Accessibility</Link>
          </nav>
        </div>
        <div className="footer-meta">
          <span>© 2026 Intelligence Systems Academy</span>
          <span>{meta.data?.issuer ?? 'Practical learning. Verifiable achievement.'}</span>
          <span className="footer-status">
            <i aria-hidden="true" /> {meta.data ? 'Connected academy' : 'Academy API unavailable'}
          </span>
        </div>
      </footer>
    </div>
  );
}
export function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      document.getElementById(hash.slice(1))?.scrollIntoView();
    } else window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, hash]);
  return null;
}
