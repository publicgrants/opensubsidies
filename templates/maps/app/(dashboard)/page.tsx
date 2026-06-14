"use client";

import * as React from "react";
import { MapView } from "@/components/dashboard/map-view";
import { GlobeSearch } from "@/components/dashboard/globe-search";
import { ResultsPanel } from "@/components/dashboard/results-drawer";
import { MapControls } from "@/components/dashboard/map-controls";
import { useGrantsStore } from "@/store/maps-store";

export default function MapsPage() {
  const initialize = useGrantsStore((s) => s.initialize);
  const loadError = useGrantsStore((s) => s.loadError);

  React.useEffect(() => {
    void initialize();
  }, [initialize]);

  // Flex row: the map fills the middle and reflows as the left sidebar / right
  // results panel open and close; the map recenters on resize (see MapView).
  // h-svh (definite viewport height) + overflow-hidden is load-bearing: the
  // results column's grant table can be thousands of px tall, and the layout
  // chain above only sets `min-h-svh` (a floor, not a cap). Without a definite
  // height here the tall table would inflate the whole page and stretch the map
  // far below the fold. The table scrolls inside its own column instead.
  return (
    <div className="relative flex h-svh w-full overflow-hidden">
      <div className="relative min-w-0 flex-1">
        <MapView />
        <GlobeSearch />
        <MapControls />
        {loadError && (
          <div className="absolute bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md border border-destructive bg-background px-3 py-2 text-xs text-destructive shadow-lg">
            Failed to load grant data: {loadError}
          </div>
        )}
      </div>
      <ResultsPanel />
    </div>
  );
}
