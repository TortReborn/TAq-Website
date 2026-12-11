"use client";

import { useState, useEffect } from 'react';

export default function HomeScrollIndicator() {
  const [showScrollIndicator, setShowScrollIndicator] = useState(true);

  useEffect(() => {
    // Check if user has already scrolled this session
    const hasScrolled = sessionStorage.getItem('homeScrolled');
    if (hasScrolled) {
      setShowScrollIndicator(false);
      return;
    }

    const handleScroll = () => {
      if (window.scrollY > 50) {
        setShowScrollIndicator(false);
        sessionStorage.setItem('homeScrolled', 'true');
        window.removeEventListener('scroll', handleScroll);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  if (!showScrollIndicator) return null;
  return (
    <div className="scroll-indicator">
      <span>Scroll</span>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 5v14M19 12l-7 7-7-7" />
      </svg>
    </div>
  );
}
