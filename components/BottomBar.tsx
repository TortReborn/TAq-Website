"use client";

import NavLink from '@/components/NavLink';
import { usePathname } from 'next/navigation';

export default function BottomBar() {
  const pathname = usePathname();

  // Hidden on every map view — the map viewport is position: fixed, so a
  // footer in the page flow only adds body height that stretches the
  // background gradient differently per route (and peeks through during
  // layout shifts). Matches the layout's usesFixedBg map-path check.
  if (pathname === '/map' || pathname.startsWith('/map/')) {
    return null;
  }

  return (
    <footer style={{
      background: 'var(--bg-nav)',
      borderTop: '1px solid var(--border-card)',
      padding: '0.75rem 1rem',
      fontSize: '0.875rem',
      marginTop: 'auto',
      flexShrink: 0
    }}>
      <div style={{
        maxWidth: '1200px',
        margin: '0 auto',
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
        gap: '1.5rem',
        alignItems: 'center'
      }}>
        {/* Guild Information Section */}
        <div style={{ 
          display: 'flex', 
          flexDirection: 'column',
          gap: '0.25rem'
        }}>
          <div style={{
            fontWeight: '700',
            color: 'var(--text-primary)',
            fontSize: '1rem'
          }}>
            The Aquarium
          </div>
          <div style={{
            color: 'var(--text-muted)',
            fontSize: '0.75rem'
          }}>
            A Wynncraft guild
          </div>
        </div>

        {/* Quick Navigation Links */}
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '1rem',
          justifyContent: 'center'
        }}>
          <NavLink
            href="/members"
            style={{
              color: 'var(--text-secondary)',
              textDecoration: 'none',
              fontWeight: '500',
              transition: 'color 0.2s ease'
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-secondary)'}
          >
            Members
          </NavLink>
          <NavLink
            href="/leaderboard"
            style={{
              color: 'var(--text-secondary)',
              textDecoration: 'none',
              fontWeight: '500',
              transition: 'color 0.2s ease'
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-secondary)'}
          >
            Leaderboard
          </NavLink>
          <NavLink
            href="/graid-event"
            style={{
              color: 'var(--text-secondary)',
              textDecoration: 'none',
              fontWeight: '500',
              transition: 'color 0.2s ease'
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-secondary)'}
          >
            Graid Event
          </NavLink>
          <NavLink
            href="/map"
            style={{
              color: 'var(--text-secondary)',
              textDecoration: 'none',
              fontWeight: '500',
              transition: 'color 0.2s ease'
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-secondary)'}
          >
            Map
          </NavLink>
          <NavLink
            href="/lootpools"
            style={{
              color: 'var(--text-secondary)',
              textDecoration: 'none',
              fontWeight: '500',
              transition: 'color 0.2s ease'
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-secondary)'}
          >
            Lootpools
          </NavLink>
          <a 
            href="https://discord.gg/njRpZwKVaa" 
            target="_blank" 
            rel="noopener noreferrer"
            style={{
              color: 'var(--color-ocean-500)',
              textDecoration: 'none',
              fontWeight: '600',
              transition: 'color 0.2s ease'
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = 'var(--color-ocean-400)'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'var(--color-ocean-500)'}
          >
            Join Discord
          </a>
        </div>

        {/* Site Information */}
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: '0.25rem',
          textAlign: 'right'
        }}>
          <div style={{
            color: 'var(--text-muted)',
            fontSize: '0.75rem'
          }}>
            Developed by Thundderr
          </div>
          <div style={{
            color: 'var(--text-muted)',
            fontSize: '0.75rem'
          }}>
            Discord: thundderr
          </div>
        </div>
      </div>

      {/* Mobile-specific styles */}
      <style jsx>{`
        @media (max-width: 640px) {
          footer {
            padding: 0.5rem;
            font-size: 0.75rem;
          }
          
          footer > div {
            grid-template-columns: 1fr;
            gap: 1rem;
            text-align: center;
          }
          
          footer > div > div:last-child {
            align-items: center;
            text-align: center;
          }
        }
        
        @media (max-width: 480px) {
          footer {
            display: none;
          }
        }
      `}</style>
    </footer>
  );
}
