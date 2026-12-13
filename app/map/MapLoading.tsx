"use client";

import { useEffect, useState } from "react";

interface MapLoadingProps {
  ready?: boolean;
  error?: string;
}

export default function MapLoading({ ready = false, error }: MapLoadingProps) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (ready || error) return;
    const timeout = setTimeout(() => setSlow(true), 12000);
    return () => clearTimeout(timeout);
  }, [ready, error]);

  return (
    <div className="map-loading" data-ready={ready} aria-hidden={ready || undefined}>
      <div className="map-loading-card">
        <p role={error ? "alert" : "status"}>{error ?? "Loading guild map"}</p>
        {!error && <div className="map-loading-bar" aria-hidden="true" />}
        {!ready && (error || slow) && (
          <button type="button" className="map-loading-retry" onClick={() => window.location.reload()}>
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
