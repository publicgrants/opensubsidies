"use client";

import * as React from "react";
import {
  PanelRightClose,
  PanelRightOpen,
  Compass,
  Bookmark,
  Clock,
  ArrowDownToLine,
  ArrowUpFromLine,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGrantsStore, type ListScope } from "@/store/maps-store";
import { cn } from "@/lib/utils";
import { GrantResultsList } from "@/components/dashboard/maps-panel";
import { FundingCard } from "@/components/dashboard/funding-card";

const SCOPES: { id: ListScope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "saved", label: "Saved" },
  { id: "recent", label: "Recent" },
];

// The results surface, docked on the RIGHT and styled to match the left sidebar:
// a flush, full-height, bordered column (no rounding/margins). On desktop it's an
// in-flow flex child whose width animates 0↔440px, so the map (its flex sibling)
// reflows and recenters as it opens/closes. On mobile it's a bottom-sheet overlay.
// Hosts the discover table (with an All/Saved/Recent scope toggle — the in-panel
// replacement for the old Watchlist/Recents routes) or the funding card.
export function ResultsPanel() {
  const resultsOpen = useGrantsStore((s) => s.resultsOpen);
  const setResultsOpen = useGrantsStore((s) => s.setResultsOpen);
  const panelView = useGrantsStore((s) => s.panelView);
  const listScope = useGrantsStore((s) => s.listScope);
  const setListScope = useGrantsStore((s) => s.setListScope);
  const total = useGrantsStore((s) => s.total);
  const savedIds = useGrantsStore((s) => s.savedIds);
  const recentIds = useGrantsStore((s) => s.recentIds);

  const isFunding = panelView === "received" || panelView === "awarded";

  const { title, Icon, count } = React.useMemo(() => {
    if (isFunding) {
      return panelView === "received"
        ? { title: "Money received", Icon: ArrowDownToLine, count: null as number | null }
        : { title: "Top funders", Icon: ArrowUpFromLine, count: null as number | null };
    }
    if (listScope === "saved")
      return { title: "Watchlist", Icon: Bookmark, count: savedIds.size };
    if (listScope === "recent")
      return { title: "Recently viewed", Icon: Clock, count: recentIds.length };
    return { title: "Find grants", Icon: Compass, count: total };
  }, [isFunding, panelView, listScope, savedIds, recentIds, total]);

  return (
    <>
      {/* Collapsed → a clear, labelled tab on the right edge to re-expand. */}
      {!resultsOpen && (
        <button
          type="button"
          onClick={() => setResultsOpen(true)}
          aria-label={`Expand ${title} panel`}
          title={`Expand ${title}`}
          className="dash-floating absolute right-0 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-2 rounded-l-xl border border-r-0 bg-background px-2 py-3 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <PanelRightOpen className="size-4 shrink-0" />
          <span className="text-[11px] font-medium [writing-mode:vertical-rl]">
            {count != null ? `${count.toLocaleString()} results` : title}
          </span>
        </button>
      )}

      {/* Connected column (desktop) / bottom-sheet overlay (mobile). */}
      <aside
        aria-hidden={!resultsOpen}
        className={cn(
          "overflow-hidden bg-background",
          // mobile: bottom-sheet overlay (does not reflow the small screen)
          "absolute inset-x-0 bottom-0 top-[38%] z-30 border-t transition-transform duration-200 ease-out",
          resultsOpen ? "translate-y-0" : "translate-y-full",
          // desktop: flush, in-flow column whose width animates (reflows the map)
          "sm:relative sm:inset-auto sm:top-auto sm:z-auto sm:translate-y-0 sm:shrink-0 sm:border-t-0 sm:border-l sm:transition-[width] sm:duration-200 sm:ease-linear",
          resultsOpen ? "sm:w-[440px]" : "sm:w-0",
        )}
      >
        <div className="flex h-full w-full flex-col sm:w-[440px]">
          {/* Header */}
          <div className="border-b">
            <div className="flex items-center gap-2 px-3 py-2.5">
              <Icon className="size-4 shrink-0 text-muted-foreground" />
              <h2 className="truncate text-sm font-semibold">{title}</h2>
              {count != null && (
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                  {count.toLocaleString()}
                </span>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto size-7"
                onClick={() => setResultsOpen(false)}
                aria-label="Collapse results"
                title="Collapse"
              >
                <PanelRightClose className="size-4" />
              </Button>
            </div>

            {/* All / Saved / Recent — discover lens only (replaces the routes) */}
            {!isFunding && (
              <div className="px-3 pb-2">
                <div className="inline-flex rounded-lg bg-sidebar-accent p-0.5">
                  {SCOPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setListScope(s.id)}
                      aria-pressed={listScope === s.id}
                      className={cn(
                        "rounded-md px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                        listScope === s.id
                          ? "bg-background shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Body */}
          <div className="flex min-h-0 flex-1 flex-col">
            {isFunding ? (
              <FundingCard view={panelView === "awarded" ? "awarded" : "received"} />
            ) : (
              <GrantResultsList />
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
