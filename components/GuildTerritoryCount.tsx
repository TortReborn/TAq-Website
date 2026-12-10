"use client";

import React, { useMemo, useState, useEffect, useId } from "react";
import dynamic from "next/dynamic";
import { Territory, getContrastColor, coordToPixel } from "@/lib/utils";
import type { RecentSnipe } from "@/lib/recent-snipes";

const RecentSnipes = dynamic(() => import("@/components/RecentSnipes"), {
  ssr: false,
  loading: () => <p className="map-snipes-status" role="status">Loading recent snipes…</p>,
});

const tabs = ['leaders', 'snipes'] as const;

/** Collapsed-state preference, remembered separately per breakpoint. */
const storageKey = (small: boolean) =>
  small ? 'territoryLeadersCollapsed:mobile' : 'territoryLeadersCollapsed';

interface GuildTerritoryCountProps {
  territories: Record<string, Territory>;
  onGuildClick?: (guildName: string) => void;
  onSnipeClick: (snipe: RecentSnipe) => void;
  guildColors: Record<string, string>;
  showLandView?: boolean;
}

interface GuildStats {
  name: string;
  originalName: string;
  count: number;
  area: number; // Area in pixels (1 pixel = 1 meter)
  color: string;
  contrastColor: string;
}

// Validate hex color format
const isValidHexColor = (color: string | undefined): boolean => {
  if (!color) return false;
  return /^#[0-9A-Fa-f]{6}$/.test(color);
};

// Format area for display (e.g., "1.2M m²" or "500K m²")
const formatArea = (area: number): string => {
  if (area >= 1_000_000) {
    return `${(area / 1_000_000).toFixed(1)}M m²`;
  } else if (area >= 1_000) {
    return `${(area / 1_000).toFixed(0)}K m²`;
  }
  return `${area.toFixed(0)} m²`;
};

function GuildTerritoryCount({ territories, onGuildClick, onSnipeClick, guildColors, showLandView = false }: GuildTerritoryCountProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [tab, setTab] = useState<typeof tabs[number]>('leaders');
  const tabId = useId();
  const [isMobile, setIsMobile] = useState(false);
  const [hasInitialized, setHasInitialized] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(true);

  // Theme detection
  useEffect(() => {
    const checkTheme = () => {
      const theme = document.documentElement.getAttribute('data-theme');
      setIsDarkMode(theme === 'dark');
    };
    checkTheme();
    const observer = new MutationObserver(checkTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  // Check if device is mobile and restore cached collapsed state
  useEffect(() => {
    const checkMobile = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobile(mobile);
    };

    // On first load, check localStorage for cached state. The key is scoped to
    // the breakpoint: opening the panel on a desktop must not leave it open on
    // a phone, where it covers most of the map.
    if (!hasInitialized) {
      const small = window.innerWidth <= 768;
      let cached: string | null = null;
      try {
        cached = localStorage.getItem(storageKey(small));
      } catch {
        // storage blocked — fall through to the size-based default
      }
      // No stored preference means collapsed on a small screen, where an open
      // panel covers most of the map.
      setIsCollapsed(cached !== null ? cached === 'true' : small);
      setHasInitialized(true);
    }

    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, [hasInitialized]);

  // Persist only a deliberate open/close. Writing on every state change would
  // also fire when a resize crosses the breakpoint, copying the desktop
  // preference onto the phone key it is meant to be kept apart from.
  const setCollapsed = (next: boolean) => {
    setIsCollapsed(next);
    try {
      localStorage.setItem(storageKey(window.innerWidth <= 768), String(next));
    } catch {
      // private mode or blocked storage — the preference just won't stick
    }
  };


  const guildStats = useMemo(() => {
    const counts: Record<string, { count: number, prefix: string, area: number }> = {};

    Object.values(territories).forEach(territory => {
      if (territory.guild && territory.guild.name) {
        if (!counts[territory.guild.name]) {
          counts[territory.guild.name] = { count: 0, prefix: territory.guild.prefix, area: 0 };
        }
        counts[territory.guild.name].count++;

        // Calculate territory area in pixels (1 pixel = 1 meter)
        if (territory.location) {
          const start = coordToPixel(territory.location.start);
          const end = coordToPixel(territory.location.end);
          const width = Math.abs(end[0] - start[0]);
          const height = Math.abs(end[1] - start[1]);
          counts[territory.guild.name].area += width * height;
        }
      }
    });

    const stats: GuildStats[] = Object.entries(counts).map(([name, data]) => {
      // Try multiple key matching strategies like in TerritoryOverlay
      // Only use color if it's a valid hex color
      const candidates = [
        guildColors[data.prefix],
        guildColors[name],
        guildColors[data.prefix?.toLowerCase()],
        guildColors[name.toLowerCase()]
      ];

      let color = '#FFFFFF';
      for (const c of candidates) {
        if (isValidHexColor(c)) {
          color = c;
          break;
        }
      }

      return {
        name: data.prefix ? `${name} [${data.prefix}]` : name,
        originalName: name,
        count: data.count,
        area: data.area,
        color: color,
        contrastColor: getContrastColor(color, isDarkMode)
      };
    });

    // Sort by area (in land view) or territory count (default) - descending
    if (showLandView) {
      stats.sort((a, b) => b.area - a.area);
    } else {
      stats.sort((a, b) => b.count - a.count);
    }

    return stats;
  }, [territories, guildColors, showLandView, isDarkMode]);

  const fontSize = 0.875; // Fixed font size in rem

  return (
    <>
      {/* Toggle button when collapsed */}
      {isCollapsed && (
        <button
          onClick={() => setCollapsed(false)}
          style={{
            position: 'absolute',
            top: '1rem',
            right: '0',
            width: '32px',
            height: '40px',
            background: 'var(--bg-card)',
            border: '2px solid var(--border-color)',
            borderRight: 'none',
            borderRadius: '8px 0 0 8px',
            zIndex: 10,
            boxShadow: '-4px 0 12px rgba(0,0,0,0.25)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--text-secondary)',
            backdropFilter: 'blur(8px)',
            transition: 'color 0.15s ease'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = 'var(--text-primary)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'var(--text-secondary)';
          }}
          aria-label="Show territory owners"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6"></polyline>
          </svg>
        </button>
      )}
      
      {/* Main panel when expanded */}
      {!isCollapsed && (
        <div 
          style={{
            position: 'absolute',
            top: '1rem',
            right: '0',
            width: isMobile ? '90vw' : '280px',
            maxWidth: '320px',
            maxHeight: isMobile ? '45vh' : '70vh',
            background: 'var(--bg-card)',
            border: '2px solid var(--border-color)',
            borderRight: 'none',
            borderRadius: '0.75rem 0 0 0.75rem',
            zIndex: 10,
            boxShadow: '-4px 0 24px rgba(0,0,0,0.25)',
            color: 'var(--text-primary)',
            backdropFilter: 'blur(8px)',
            transform: isCollapsed ? 'translateX(100%)' : 'translateX(0)',
            transition: 'transform 0.3s ease',
            display: 'flex',
            flexDirection: 'column',
            touchAction: 'pan-y', // Allow vertical touch actions
            overscrollBehavior: 'contain'
          }}
          onMouseDown={(e) => {
            // Stop propagation to prevent map interaction
            e.stopPropagation();
          }}
          onMouseMove={(e) => {
            // Stop propagation to prevent map panning
            e.stopPropagation();
          }}
          onMouseUp={(e) => {
            // Stop propagation to prevent map interaction
            e.stopPropagation();
          }}
          onTouchStart={(e) => {
            // Stop propagation to prevent map interaction
            e.stopPropagation();
          }}
          onTouchMove={(e) => {
            // Stop propagation to prevent map panning
            e.stopPropagation();
          }}
          onTouchEnd={(e) => {
            // Stop propagation to prevent map interaction
            e.stopPropagation();
          }}
          onKeyDown={event => event.stopPropagation()}
          className="guild-territory-count"
        >
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0.6rem 0.75rem',
            borderBottom: '1px solid var(--border-color)',
            flexShrink: 0
          }}>
            <div className="map-sidebar-tabs" role="tablist" aria-label="Territory activity" onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              event.stopPropagation();
              const next = event.key === 'Home' || (event.key !== 'End' && tab === 'snipes') ? 0 : 1;
              setTab(tabs[next]);
              event.currentTarget.querySelectorAll('button')[next]?.focus();
            }}>
              {tabs.map(key => (
                <button key={key} type="button" className="map-sidebar-tab" role="tab"
                  id={`${tabId}-${key}`} aria-controls={`${tabId}-${key}-panel`}
                  aria-selected={key === tab} tabIndex={key === tab ? 0 : -1} onClick={() => setTab(key)}>
                  {key === 'snipes' ? 'Recent Snipes' : showLandView ? 'Land Held' : 'Territory Leaders'}
                </button>
              ))}
            </div>
            <button
              onClick={() => setCollapsed(true)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                padding: '4px',
                borderRadius: '4px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--bg-secondary)';
                e.currentTarget.style.color = 'var(--text-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
                e.currentTarget.style.color = 'var(--text-secondary)';
              }}
              aria-label="Hide territory owners"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </button>
          </div>
          
          <div style={{
            flex: 1,
            overflowY: 'auto',
            padding: '1.25rem',
            paddingTop: '1rem',
            touchAction: 'pan-y', // Allow only vertical scrolling
            overscrollBehavior: 'contain', // Prevent scroll chaining
            userSelect: 'none', // Disable text selection
            WebkitUserSelect: 'none', // Safari
            MozUserSelect: 'none', // Firefox
            msUserSelect: 'none' // IE/Edge
          }}
          onMouseDown={(e) => {
            // Stop propagation to prevent map panning
            e.stopPropagation();
          }}
          onMouseMove={(e) => {
            // Stop propagation to prevent map panning
            e.stopPropagation();
          }}
          onMouseUp={(e) => {
            // Stop propagation to prevent map panning
            e.stopPropagation();
          }}
          onTouchStart={(e) => {
            // Stop propagation to prevent map from receiving touch events
            e.stopPropagation();
          }}
          onTouchMove={(e) => {
            // Stop propagation to prevent map panning
            e.stopPropagation();
          }}
          onTouchEnd={(e) => {
            // Stop propagation to prevent map from receiving touch events
            e.stopPropagation();
          }}
          className="guild-list-container"
          >
      <div role="tabpanel" id={`${tabId}-leaders-panel`} aria-labelledby={`${tabId}-leaders`} hidden={tab !== 'leaders'}>
      {tab === 'leaders' && (guildStats.length > 0 ? (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {guildStats.map((guild, index) => (
            <li
              key={guild.name}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '0.25rem',
                fontSize: `${fontSize}rem`,
                padding: '0.35rem 0.75rem',
                borderRadius: '0.5rem',
                background: 'var(--bg-secondary)',
                border: '1px solid transparent',
                cursor: onGuildClick ? 'pointer' : 'default',
              }}
              // Whole pill is the click target — the handler used to live on
              // the name span only, so the count and row padding were dead
              onClick={() => onGuildClick && onGuildClick(guild.originalName)}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--bg-hover)';
                e.currentTarget.style.borderColor = 'var(--border-color)';
                e.currentTarget.style.transform = 'translateX(-2px)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'var(--bg-secondary)';
                e.currentTarget.style.borderColor = 'transparent';
                e.currentTarget.style.transform = 'translateX(0)';
              }}
            >
              <span
                style={{
                  color: guild.contrastColor,
                  fontWeight: 'bold',
                  textDecoration: 'none',
                  flex: 1,
                }}
              >
                {guild.name}
              </span>
              <span style={{
                color: 'var(--text-secondary)',
                fontWeight: '600',
                backgroundColor: 'var(--bg-tertiary)',
                padding: '0.25rem 0.5rem',
                borderRadius: '0.25rem',
                fontSize: '0.85em',
                minWidth: showLandView ? '4rem' : '2rem',
                textAlign: 'center'
              }}>
                {showLandView ? formatArea(guild.area) : guild.count}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p style={{ textAlign: 'center', color: 'var(--text-secondary)', margin: 0 }}>No guilds hold territory.</p>
      ))}
      </div>
      <div role="tabpanel" id={`${tabId}-snipes-panel`} aria-labelledby={`${tabId}-snipes`} hidden={tab !== 'snipes'}>
        {tab === 'snipes' && <RecentSnipes onJump={snipe => {
          if (isMobile) setIsCollapsed(true);
          onSnipeClick(snipe);
        }} />}
      </div>
          </div>
      
      <style jsx>{`
        .guild-list-container {
          scroll-behavior: auto !important;
          overscroll-behavior: auto !important;
          -webkit-overflow-scrolling: touch !important;
        }
        
        .guild-list-container::-webkit-scrollbar {
          width: 8px;
        }
        
        .guild-list-container::-webkit-scrollbar-track {
          background: var(--bg-secondary);
          border-radius: 8px;
          margin: 4px 0;
        }
        
        .guild-list-container::-webkit-scrollbar-thumb {
          background: var(--border-color);
          border-radius: 8px;
          transition: background-color 0.2s ease;
        }
        
        .guild-list-container::-webkit-scrollbar-thumb:hover {
          background: var(--accent-color);
        }
        
        .guild-list-container::-webkit-scrollbar-thumb:active {
          background: var(--accent-color);
          opacity: 0.8;
        }
        
        /* Firefox scrollbar styling */
        .guild-list-container {
          scrollbar-width: thin;
          scrollbar-color: var(--border-color) var(--bg-secondary);
        }
      `}</style>
        </div>
      )}
    </>
  );
}

export default React.memo(GuildTerritoryCount);
