"use client";

import type { ReactNode } from "react";
import { useState, useEffect, useTransition } from "react";
import { usePathname, useRouter } from 'next/navigation';
import NavLink, { NavigationContext } from '@/components/NavLink';
import AnalyticsProvider from '@/components/AnalyticsProvider';
import BottomBar from '@/components/BottomBar';
import { Analytics } from "@vercel/analytics/react";
import { useExecSession } from '@/hooks/useExecSession';
import { RANK_HIERARCHY } from '@/lib/rank-constants';
import { ViewAsContext, type ViewAsMode } from '@/hooks/useViewAs';
import { useWikiSession } from '@/hooks/useWikiSession';
import { canEnterChronicle } from '@/lib/chronicle-gate';

export default function SiteShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [entryPath, setEntryPath] = useState<string | null>(pathname);
  const router = useRouter();
  const [navigationPending, startNavigation] = useTransition();
  const [showNavigationProgress, setShowNavigationProgress] = useState(false);

  useEffect(() => {
    if (!navigationPending) return;
    const timer = setTimeout(() => setShowNavigationProgress(true), 120);
    return () => clearTimeout(timer);
  }, [navigationPending]);

  useEffect(() => {
    if (entryPath !== null && entryPath !== pathname) setEntryPath(null);
  }, [entryPath, pathname]);

  function navigate(href: string) {
    if (!navigationPending) setShowNavigationProgress(false);
    startNavigation(() => router.push(href));
  }

  const usesFixedBg = !(pathname === '/map' || pathname.startsWith('/map/'));
  const isMembersPage = pathname === '/members';
  const isReadingSurface = pathname.startsWith('/chronicle');
  const [darkMode, setDarkMode] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [viewAs, setViewAs] = useState<ViewAsMode>('normal');
  const [viewAsOpen, setViewAsOpen] = useState(false);
  const { authenticated: realAuthenticated, isExec: realIsExec, user: realUser } = useExecSession();
  const { reallyChronicler: isReallyChronicler, canReview: wikiCanReview } = useWikiSession();
  const showChronicle = canEnterChronicle({ canReview: wikiCanReview });

  const authenticated = viewAs === 'non-member' ? false : realAuthenticated;
  const isExec =
    viewAs === 'non-member' || viewAs === 'below-angler' || viewAs === 'angler' ? false : realIsExec;
  const user = viewAs === 'non-member' ? null
    : viewAs === 'below-angler' ? (realUser ? { ...realUser, rank: 'Piranha', role: 'member' as const } : realUser)
    : viewAs === 'angler' ? (realUser ? { ...realUser, rank: 'Angler', role: 'member' as const } : realUser)
    : realUser;
  const rankIdx = user?.rank ? RANK_HIERARCHY.indexOf(user.rank) : -1;
  const ANGLER_IDX = RANK_HIERARCHY.indexOf('Angler');
  const HAMMERHEAD_IDX = RANK_HIERARCHY.indexOf('Hammerhead');
  const isAngler = rankIdx >= ANGLER_IDX && rankIdx < HAMMERHEAD_IDX;
  const isExecRank = rankIdx >= HAMMERHEAD_IDX;
  const isBelowAngler = authenticated && rankIdx >= 0 && rankIdx < ANGLER_IDX;

  useEffect(() => {
    if (!viewAsOpen) return;
    const handleClick = () => setViewAsOpen(false);
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, [viewAsOpen]);

  const toggleDarkMode = () => {
    const newDarkMode = !darkMode;
    setDarkMode(newDarkMode);

    if (newDarkMode) {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('theme', 'light');
    }
  };

  useEffect(() => {
    setDarkMode(document.documentElement.dataset.theme === 'dark');
  }, []);

  return (
    <NavigationContext.Provider value={navigate}>
      {usesFixedBg && <div className="site-bg-fixed" aria-hidden="true" />}
      {usesFixedBg && <div className={`site-bg-dark-overlay${isMembersPage ? ' is-active' : ''}`} aria-hidden="true" />}
      {usesFixedBg && isReadingSurface && <div className="site-bg-reading" aria-hidden="true" />}

      <nav className="nav-font site-nav" style={{
        width: '100%',
        background: 'var(--bg-nav)',
        padding: '1rem 1.5rem',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
        position: 'relative'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '2rem' }}>
          <NavLink
            href="/"
            style={{
              textDecoration: 'none',
              transition: 'all 0.3s ease',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '6px',
              borderRadius: '8px',
              background: 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)',
              boxShadow: '0 2px 8px rgba(0,0,0,0.15), inset 0 1px 2px rgba(255,255,255,0.1)',
              border: '1px solid rgba(255,255,255,0.1)'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'scale(1.1)';
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.25), inset 0 1px 2px rgba(255,255,255,0.1)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'scale(1)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15), inset 0 1px 2px rgba(255,255,255,0.1)';
            }}
          >
            <img
              src="/images/guildimages/icontransparent.96.webp"
              alt="Home"
              style={{
                width: '42px',
                height: '42px',
                objectFit: 'contain',
                filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.2))'
              }}
            />
          </NavLink>

          <div className="desktop-nav" style={{
            display: 'flex',
            gap: '1.5rem',
            alignItems: 'center'
          }}>
          <NavLink
            href="/members"
            style={{
              color: 'var(--text-primary)',
              fontWeight: 'bold',
              fontSize: '1.125rem',
              textDecoration: 'none',
              transition: 'all 0.3s ease',
              padding: '8px 12px',
              borderRadius: '6px'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.boxShadow = 'none';
            }}
          >Members</NavLink>
          <NavLink
            href="/leaderboard"
            style={{
              color: 'var(--text-primary)',
              fontWeight: 'bold',
              fontSize: '1.125rem',
              textDecoration: 'none',
              transition: 'all 0.3s ease',
              padding: '8px 12px',
              borderRadius: '6px'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.boxShadow = 'none';
            }}
          >Leaderboard</NavLink>
          <NavLink
            href="/graid-event"
            style={{
              color: 'var(--text-primary)',
              fontWeight: 'bold',
              fontSize: '1.125rem',
              textDecoration: 'none',
              transition: 'all 0.3s ease',
              padding: '8px 12px',
              borderRadius: '6px'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.boxShadow = 'none';
            }}
          >Graid Event</NavLink>
          <NavLink
            href="/map"
            style={{
              color: 'var(--text-primary)',
              fontWeight: 'bold',
              fontSize: '1.125rem',
              textDecoration: 'none',
              transition: 'all 0.3s ease',
              padding: '8px 12px',
              borderRadius: '6px'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.boxShadow = 'none';
            }}
          >Map</NavLink>
          {showChronicle && (
          <NavLink
            href="/chronicle"
            style={{
              color: 'var(--text-primary)',
              fontWeight: 'bold',
              fontSize: '1.125rem',
              textDecoration: 'none',
              transition: 'all 0.3s ease',
              padding: '8px 12px',
              borderRadius: '6px'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.boxShadow = 'none';
            }}
          >Chronicle</NavLink>
          )}
          <NavLink
            href="/lootpools"
            style={{
              color: 'var(--text-primary)',
              fontWeight: 'bold',
              fontSize: '1.125rem',
              textDecoration: 'none',
              transition: 'all 0.3s ease',
              padding: '8px 12px',
              borderRadius: '6px'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.boxShadow = 'none';
            }}
          >Lootpools</NavLink>
          {authenticated && (
          <NavLink
            href="/profile"
            style={{
              color: 'var(--text-primary)',
              fontWeight: 'bold',
              fontSize: '1.125rem',
              textDecoration: 'none',
              transition: 'all 0.3s ease',
              padding: '8px 12px',
              borderRadius: '6px'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.boxShadow = 'none';
            }}
          >Profile</NavLink>
          )}
          {isExec && (
          <NavLink
            href="/exec"
            style={{
              color: 'var(--text-primary)',
              fontWeight: 'bold',
              fontSize: '1.125rem',
              textDecoration: 'none',
              transition: 'all 0.3s ease',
              padding: '8px 12px',
              borderRadius: '6px'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
              e.currentTarget.style.boxShadow = 'none';
            }}
          >Manage</NavLink>
          )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          {authenticated && isAngler ? (
            <NavLink
              href="/apply/hammerhead"
              className="mobile-apply-button"
              style={{
                padding: '8px 16px',
                background: 'linear-gradient(135deg, #396aff 0%, #2050d4 100%)',
                color: 'white',
                textDecoration: 'none',
                borderRadius: '8px',
                fontSize: '0.875rem',
                fontWeight: '600',
                transition: 'all 0.3s ease',
                border: 'none',
                cursor: 'pointer',
                boxShadow: '0 2px 4px rgba(57, 106, 255, 0.3)'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-1px)';
                e.currentTarget.style.boxShadow = '0 4px 8px rgba(57, 106, 255, 0.4)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = '0 2px 4px rgba(57, 106, 255, 0.3)';
              }}
            >
              Hammerhead Application
            </NavLink>
          ) : isBelowAngler ? (
            <button
              type="button"
              disabled
              title="You can only apply for Hammerhead once you reach Angler rank."
              aria-label="Hammerhead application, Angler rank required"
              className="mobile-apply-button"
              style={{
                padding: '8px 16px',
                background: 'linear-gradient(135deg, rgba(57, 106, 255, 0.25) 0%, rgba(32, 80, 212, 0.25) 100%)',
                color: 'rgba(255,255,255,0.55)',
                borderRadius: '8px',
                fontSize: '0.875rem',
                fontWeight: '600',
                border: '1px solid rgba(57, 106, 255, 0.25)',
                cursor: 'not-allowed',
                opacity: 0.6,
                fontFamily: 'inherit',
                boxShadow: 'none',
              }}
            >
              Hammerhead Application
            </button>
          ) : !(authenticated && isExecRank) && (
            <a
              href="https://discord.gg/njRpZwKVaa"
              target="_blank"
              rel="noopener noreferrer"
              className="mobile-apply-button"
              style={{
                padding: '8px 16px',
                background: 'linear-gradient(135deg, #5865f2 0%, #4752c4 100%)',
                color: 'white',
                textDecoration: 'none',
                borderRadius: '8px',
                fontSize: '0.875rem',
                fontWeight: '600',
                transition: 'all 0.3s ease',
                border: 'none',
                cursor: 'pointer',
                boxShadow: '0 2px 4px rgba(88, 101, 242, 0.3)'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-1px)';
                e.currentTarget.style.boxShadow = '0 4px 8px rgba(88, 101, 242, 0.4)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = '0 2px 4px rgba(88, 101, 242, 0.3)';
              }}
            >
              Apply
            </a>
          )}

          {!authenticated && (
          <NavLink
            href="/login"
            className="mobile-apply-button"
            style={{
              padding: '8px 16px',
              background: 'linear-gradient(135deg, rgba(255,255,255,0.15) 0%, rgba(255,255,255,0.05) 100%)',
              color: 'var(--text-primary)',
              textDecoration: 'none',
              borderRadius: '8px',
              fontSize: '0.875rem',
              fontWeight: '600',
              transition: 'all 0.3s ease',
              border: '1px solid rgba(255,255,255,0.15)',
              cursor: 'pointer',
              boxShadow: '0 2px 4px rgba(0,0,0,0.15)'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-1px)';
              e.currentTarget.style.boxShadow = '0 4px 8px rgba(0,0,0,0.25)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.boxShadow = '0 2px 4px rgba(0,0,0,0.15)';
            }}
          >
            Sign in
          </NavLink>
          )}

          {realIsExec && (
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              aria-label="View as different role"
              onClick={(e) => { e.stopPropagation(); setViewAsOpen(!viewAsOpen); }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '6px 10px',
                background: viewAs !== 'normal'
                  ? 'linear-gradient(135deg, rgba(251,191,36,0.2) 0%, rgba(251,191,36,0.1) 100%)'
                  : 'transparent',
                border: viewAs !== 'normal' ? '1px solid rgba(251,191,36,0.4)' : '1px solid transparent',
                borderRadius: '6px',
                color: viewAs !== 'normal' ? '#fbbf24' : 'var(--text-muted)',
                fontSize: '0.75rem',
                fontWeight: '600',
                cursor: 'pointer',
                fontFamily: 'inherit',
                transition: 'all 0.2s ease',
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                <circle cx="12" cy="12" r="3"/>
              </svg>
              {viewAs !== 'normal' && (
                <span>{viewAs === 'non-member' ? 'Non-member' : viewAs === 'below-angler' ? 'Below Angler' : 'Angler+'}</span>
              )}
            </button>
            {viewAsOpen && (
              <div style={{
                position: 'absolute',
                top: 'calc(100% + 4px)',
                right: 0,
                background: 'var(--bg-nav)',
                border: '1px solid var(--border-color)',
                borderRadius: '8px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                zIndex: 1001,
                minWidth: '180px',
                overflow: 'hidden',
              }}>
                <div style={{ padding: '8px 12px', fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--border-color)' }}>
                  View As
                </div>
                {([
                  { value: 'normal' as const, label: 'Normal (You)' },
                  { value: 'non-member' as const, label: 'Non-guild Member' },
                  { value: 'below-angler' as const, label: 'Guild Member (Below Angler)' },
                  { value: 'angler' as const, label: 'Angler+' },
                  ...(isReallyChronicler
                    ? [{ value: 'non-chronicler' as const, label: 'Non-chronicler (Chronicle)' }]
                    : []),
                ]).map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setViewAs(opt.value); setViewAsOpen(false); }}
                    style={{
                      display: 'block',
                      width: '100%',
                      padding: '10px 12px',
                      background: viewAs === opt.value ? 'rgba(57,106,255,0.1)' : 'transparent',
                      border: 'none',
                      color: viewAs === opt.value ? '#396aff' : 'var(--text-primary)',
                      fontSize: '0.85rem',
                      fontWeight: viewAs === opt.value ? '600' : '400',
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      transition: 'background 0.15s ease',
                    }}
                    onMouseEnter={(e) => {
                      if (viewAs !== opt.value) e.currentTarget.style.background = 'rgba(255,255,255,0.05)';
                    }}
                    onMouseLeave={(e) => {
                      if (viewAs !== opt.value) e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    {viewAs === opt.value ? '\u2713 ' : ''}{opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          )}

          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <button
            type="button"
            aria-label="Toggle dark mode"
            onClick={toggleDarkMode}
            style={{
              position: 'relative',
              width: '64px',
              height: '32px',
              background: darkMode ? '#374151' : '#b2e9f7',
              borderRadius: '16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 8px',
              transition: 'all 0.3s',
              border: `1px solid ${darkMode ? '#4b5563' : '#82d8f1'}`,
              cursor: 'pointer'
            }}
          >
            <span style={{
              flex: 1,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              opacity: darkMode ? 0.4 : 1,
              transition: 'opacity 0.3s'
            }}>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="10" cy="10" r="4" fill="#FBBF24" />
                <g stroke="#FBBF24" strokeWidth="2">
                  <line x1="10" y1="1" x2="10" y2="3" />
                  <line x1="10" y1="17" x2="10" y2="19" />
                  <line x1="1" y1="10" x2="3" y2="10" />
                  <line x1="17" y1="10" x2="19" y2="10" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="14.36" y1="14.36" x2="15.78" y2="15.78" />
                  <line x1="4.22" y1="15.78" x2="5.64" y2="14.36" />
                  <line x1="14.36" y1="5.64" x2="15.78" y2="4.22" />
                </g>
              </svg>
            </span>
            <span style={{
              flex: 1,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              opacity: darkMode ? 1 : 0.4,
              transition: 'opacity 0.3s'
            }}>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M17.293 13.293A8 8 0 0 1 6.707 2.707a8.001 8.001 0 1 0 10.586 10.586z" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.5" />
              </svg>
            </span>
            <span
              style={{
                position: 'absolute',
                left: darkMode ? '4px' : '36px',
                width: '24px',
                height: '24px',
                background: 'white',
                borderRadius: '50%',
                boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                transition: 'left 0.3s ease'
              }}
            />
          </button>
          </div>

          <button
            type="button"
            aria-label="Toggle mobile menu"
            className="mobile-menu-button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            style={{
              flexDirection: 'column',
              justifyContent: 'center',
              alignItems: 'center',
              width: '40px',
              height: '40px',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              gap: '4px'
            }}
          >
            <span style={{
              width: '24px',
              height: '2px',
              background: 'var(--text-primary)',
              transition: 'all 0.3s ease',
              transform: mobileMenuOpen ? 'rotate(45deg) translateY(6px)' : 'none'
            }} />
            <span style={{
              width: '24px',
              height: '2px',
              background: 'var(--text-primary)',
              transition: 'all 0.3s ease',
              opacity: mobileMenuOpen ? 0 : 1
            }} />
            <span style={{
              width: '24px',
              height: '2px',
              background: 'var(--text-primary)',
              transition: 'all 0.3s ease',
              transform: mobileMenuOpen ? 'rotate(-45deg) translateY(-6px)' : 'none'
            }} />
          </button>
        </div>

        {mobileMenuOpen && (
          <div style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            background: 'var(--bg-nav)',
            border: '1px solid var(--border-color)',
            borderTop: 'none',
            borderRadius: '0 0 8px 8px',
            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
            zIndex: 1000,
            padding: '1rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem'
          }}>
            <NavLink
              href="/members"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: 'var(--text-primary)',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Members</NavLink>
            <NavLink
              href="/leaderboard"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: 'var(--text-primary)',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Leaderboard</NavLink>
            <NavLink
              href="/graid-event"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: 'var(--text-primary)',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Graid Event</NavLink>
            <NavLink
              href="/map"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: 'var(--text-primary)',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Map</NavLink>
            {showChronicle && (
            <NavLink
              href="/chronicle"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: 'var(--text-primary)',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Chronicle</NavLink>
            )}
            <NavLink
              href="/lootpools"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: 'var(--text-primary)',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Lootpools</NavLink>
            {authenticated && (
            <NavLink
              href="/profile"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: 'var(--text-primary)',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Profile</NavLink>
            )}
            {isExec && (
            <NavLink
              href="/exec"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: 'var(--text-primary)',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Manage</NavLink>
            )}
            {authenticated && isAngler && (
            <NavLink
              href="/apply/hammerhead"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: '#396aff',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(57,106,255,0.15) 0%, rgba(57,106,255,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Hammerhead Application</NavLink>
            )}
            {isBelowAngler && (
            <button
              type="button"
              disabled
              title="You can only apply for Hammerhead once you reach Angler rank."
              aria-label="Hammerhead application, Angler rank required"
              style={{
                color: 'rgba(57, 106, 255, 0.55)',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textAlign: 'left',
                padding: '12px 16px',
                borderRadius: '6px',
                background: 'transparent',
                border: 'none',
                cursor: 'not-allowed',
                opacity: 0.65,
                fontFamily: 'inherit',
              }}
            >Hammerhead Application (Angler only)</button>
            )}
            {!(authenticated && isAngler) && !isBelowAngler && !(authenticated && isExecRank) && (
            <a
              href="https://discord.gg/njRpZwKVaa"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: '#5865f2',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(88,101,242,0.15) 0%, rgba(88,101,242,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Apply</a>
            )}
            {!authenticated && (
            <NavLink
              href="/login"
              onClick={() => setMobileMenuOpen(false)}
              style={{
                color: 'var(--text-primary)',
                fontWeight: 'bold',
                fontSize: '1.125rem',
                textDecoration: 'none',
                padding: '12px 16px',
                borderRadius: '6px',
                transition: 'all 0.3s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.05) 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >Sign in</NavLink>
            )}
          </div>
        )}
        {navigationPending && showNavigationProgress && <div className="site-nav-progress" aria-hidden="true" />}
        <div className="site-nav-status" role="status">
          {navigationPending && showNavigationProgress ? 'Loading page' : ''}
        </div>
      </nav>
      <div
        className={usesFixedBg ? 'site-content site-content-with-bg' : 'site-content'}
        data-route-shoreline={pathname !== entryPath ? '' : undefined}
        style={{ flex: '1 0 auto' }}
      >
        <ViewAsContext.Provider value={viewAs}>
        <AnalyticsProvider>
          {children}
        </AnalyticsProvider>
        </ViewAsContext.Provider>
      </div>
      <Analytics
        debug={false}
        beforeSend={(event) => {
          if (typeof window !== 'undefined' && localStorage.getItem('disableAnalytics') === 'true') {
            return null;
          }
          return event;
        }}
      />
      <BottomBar />
    </NavigationContext.Provider>
  );
}
