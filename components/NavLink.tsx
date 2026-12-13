'use client';

import Link from 'next/link';
import { createContext, useContext, useEffect, useRef, type ReactNode, type CSSProperties, type MouseEvent } from 'react';
import { preload, useSWRConfig } from 'swr';
import { fetcher } from '@/hooks/fetcher';
import { GRAID_EVENT_SUMMARY_URL, GRAID_EVENT_URL } from '@/hooks/useGraidEvent';

const routePrefetch: Record<string, string[]> = {
  '/members': ['/api/members'],
  '/graid-event': [GRAID_EVENT_SUMMARY_URL],
  '/lootpools': ['/api/lootpools/weekly'],
  '/profile': ['/api/profile'],
};

export const NavigationContext = createContext<((href: string) => void) | null>(null);

interface NavLinkProps {
  href: string;
  children: ReactNode;
  style?: CSSProperties;
  className?: string;
  onMouseEnter?: (e: MouseEvent<HTMLAnchorElement>) => void;
  onMouseLeave?: (e: MouseEvent<HTMLAnchorElement>) => void;
  onClick?: () => void;
}

export default function NavLink({ href, children, style, className, onMouseEnter, onMouseLeave, onClick }: NavLinkProps) {
  const navigate = useContext(NavigationContext);
  const { cache } = useSWRConfig();
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  }, []);

  function prefetchUrls() {
    if (href === '/leaderboard' && cache.get('/api/auth/exec-session')?.data?.authenticated) {
      return ['/api/members/activity'];
    }
    return routePrefetch[href];
  }

  function preloadData(urls: string[]) {
    for (const url of urls) {
      if (cache.get(url)?.data === undefined) {
        preload(url, fetcher)?.catch(() => undefined);
      }
    }
  }

  return (
    <Link
      href={href}
      style={style}
      className={className}
      onMouseEnter={event => {
        onMouseEnter?.(event);
        const urls = prefetchUrls();
        if (urls) hoverTimer.current = setTimeout(() => preloadData(urls), 200);
      }}
      onMouseLeave={event => {
        onMouseLeave?.(event);
        if (hoverTimer.current) clearTimeout(hoverTimer.current);
      }}
      onClick={onClick}
      onNavigate={event => {
        if (hoverTimer.current) clearTimeout(hoverTimer.current);
        preloadData(prefetchUrls() ?? []);
        if (href === '/graid-event') preloadData([GRAID_EVENT_URL]);
        if (navigate) {
          event.preventDefault();
          navigate(href);
        }
      }}
    >
      {children}
    </Link>
  );
}
