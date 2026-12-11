"use client";

import { useState, useEffect } from 'react';
import AnimatedCounter from '@/components/AnimatedCounter';

interface PublicStats {
  guild: {
    level: number | null;
    levelPlacement: number | null;
    wars: number | null;
    warsPlacement: number | null;
    raids: number | null;
    raidsPlacement: number | null;
    territories: number | null;
  };
  hqSnipes: {
    season: number | null;
    count: number;
  };
}

export default function HomeStats() {
  const [stats, setStats] = useState<PublicStats | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetch('/api/public-stats')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setStats(data);
      })
      .catch(() => {
        // stats tiles just stay in their loading state
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
  <section className="home-section home-stats-section">
    <div className="home-section-content">
      <h2 className="home-section-title">Guild Stats</h2>
      <div className="home-stats-grid">
        <div className="home-stat-card">
          <AnimatedCounter
            value={stats?.guild.wars ?? null}
            className="home-stat-value"
          />
          <span className="home-stat-label">Total Wars</span>
          {stats?.guild.warsPlacement && (
            <span className="home-stat-badge">Server Rank #{stats.guild.warsPlacement}</span>
          )}
        </div>
        <div className="home-stat-card">
          <AnimatedCounter
            value={stats?.guild.raids ?? null}
            className="home-stat-value"
          />
          <span className="home-stat-label">Guild Raids</span>
          {stats?.guild.raidsPlacement && (
            <span className="home-stat-badge">Server Rank #{stats.guild.raidsPlacement}</span>
          )}
        </div>
        <div className="home-stat-card">
          <AnimatedCounter
            value={stats?.guild.level ?? null}
            className="home-stat-value"
          />
          <span className="home-stat-label">Guild Level</span>
          {stats?.guild.levelPlacement && (
            <span className="home-stat-badge">Server Rank #{stats.guild.levelPlacement}</span>
          )}
        </div>
        <div className="home-stat-card">
          <AnimatedCounter
            value={stats?.hqSnipes.count ?? null}
            className="home-stat-value"
          />
          <span className="home-stat-label">HQ Snipes</span>
          <span className="home-stat-badge">
            {stats?.hqSnipes.season ? `Season ${stats.hqSnipes.season}` : 'This Season'}
          </span>
        </div>
      </div>
    </div>
  </section>
  );
}
