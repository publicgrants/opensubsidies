"use client";

import * as React from "react";
import {
  Bookmark,
  Clock,
  X,
  Loader2,
  Globe2,
  Sparkles,
  ExternalLink,
  CalendarClock,
  Banknote,
  Target,
  Building2,
  ScrollText,
  ChevronRight,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGrantsStore, type ListScope } from "@/store/maps-store";
import { fetchGrantProse } from "@/mock-data/locations";
import type {
  Grant,
  GrantStatus,
  InstrumentType,
} from "@/mock-data/locations";
import { cn } from "@/lib/utils";

type PanelMode = "all" | "favorites" | "recents";

export const panelConfig = {
  all: {
    title: "Discover Grants",
    subtitleSingular: "grant scheme indexed",
    subtitlePlural: "grant schemes indexed",
    emptyIcon: Globe2,
    emptyTitle: "No grants match your filters",
    emptyDescription:
      "Try clearing the sector, region, or instrument filters to widen the search.",
  },
  favorites: {
    title: "Watchlist",
    subtitleSingular: "saved grant",
    subtitlePlural: "saved grants",
    emptyIcon: Bookmark,
    emptyTitle: "Your watchlist is empty",
    emptyDescription:
      "Use the bookmark icon on a grant to keep an eye on its deadline and updates.",
  },
  recents: {
    title: "Recently Viewed",
    subtitleSingular: "grant in history",
    subtitlePlural: "grants in history",
    emptyIcon: Clock,
    emptyTitle: "No recently viewed grants",
    emptyDescription:
      "Open any grant to start building your reviewing history.",
  },
};

const STATUS_META: Record<GrantStatus, { label: string; cls: string; dot: string }> = {
  open: {
    label: "Open",
    cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    dot: "bg-emerald-500",
  },
  "closing-soon": {
    label: "Closing soon",
    cls: "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30",
    dot: "bg-orange-500 animate-pulse",
  },
  upcoming: {
    label: "Upcoming",
    cls: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
    dot: "bg-blue-500",
  },
  closed: {
    label: "Closed",
    cls: "bg-muted text-muted-foreground border-border",
    dot: "bg-muted-foreground",
  },
};

function symbolFor(currency: string): string {
  switch (currency) {
    case "EUR":
      return "€";
    case "USD":
      return "$";
    case "GBP":
      return "£";
    case "JPY":
    case "CNY":
      return "¥";
    default:
      return "";
  }
}

function fmtAmount(amount: number, currency: string | null): string {
  const sym = currency ? symbolFor(currency) : "";
  const prefix = sym || (currency ? `${currency} ` : "");
  if (amount >= 1_000_000_000) return `${prefix}${(amount / 1_000_000_000).toFixed(1)}B`;
  if (amount >= 1_000_000) return `${prefix}${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `${prefix}${(amount / 1_000).toFixed(0)}K`;
  return `${prefix}${amount}`;
}

function fmtAmountRange(
  min: number | null,
  max: number | null,
  currency: string | null,
): string | null {
  if (min !== null && max !== null) {
    if (min === max) return fmtAmount(max, currency);
    return `${fmtAmount(min, currency)}–${fmtAmount(max, currency)}`;
  }
  if (max !== null) return `up to ${fmtAmount(max, currency)}`;
  if (min !== null) return `from ${fmtAmount(min, currency)}`;
  return null;
}

function daysUntil(iso: string): number {
  const d = new Date(iso).getTime();
  const now = Date.now();
  return Math.ceil((d - now) / (1000 * 60 * 60 * 24));
}

function fmtDeadline(
  closesAt: string | null,
  status: GrantStatus,
  applicationMode: Grant["applicationMode"],
): { label: string; tone: "danger" | "warn" | "ok" | "muted" } {
  if (status === "closed") return { label: "Closed", tone: "muted" };
  if (!closesAt) {
    return applicationMode === "rolling"
      ? { label: "Rolling intake", tone: "ok" }
      : { label: "No published deadline", tone: "muted" };
  }
  const days = daysUntil(closesAt);
  if (status === "upcoming") return { label: `Opens in ${Math.max(0, days)}d`, tone: "ok" };
  if (days < 0) return { label: "Closed", tone: "muted" };
  if (days === 0) return { label: "Closes today", tone: "danger" };
  if (days === 1) return { label: "1 day left", tone: "danger" };
  if (days <= 14) return { label: `${days} days left`, tone: "danger" };
  if (days <= 60) return { label: `${days} days left`, tone: "warn" };
  return {
    label: new Date(closesAt).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    tone: "ok",
  };
}

const INSTRUMENT_LABEL: Record<InstrumentType, string> = {
  grant: "Grant",
  loan: "Loan",
  guarantee: "Guarantee",
  voucher: "Voucher",
  equity: "Equity",
  mixed: "Mixed / blended",
  unknown: "Unspecified instrument",
};

// ── Compact cells for the dense results table ────────────────────────────────
function amountShort(
  min: number | null,
  max: number | null,
  currency: string | null,
): string {
  if (max !== null) return fmtAmount(max, currency);
  if (min !== null) return `${fmtAmount(min, currency)}+`;
  return "—";
}

function deadlineCell(
  closesAt: string | null,
  status: GrantStatus,
  applicationMode: Grant["applicationMode"],
): { label: string; tone: "danger" | "warn" | "ok" | "muted" } {
  const { tone } = fmtDeadline(closesAt, status, applicationMode);
  let label: string;
  if (status === "closed") label = "Closed";
  else if (!closesAt) label = applicationMode === "rolling" ? "Rolling" : "—";
  else {
    const days = daysUntil(closesAt);
    if (status === "upcoming") label = `+${Math.max(0, days)}d`;
    else if (days < 0) label = "Closed";
    else if (days === 0) label = "Today";
    else if (days <= 99) label = `${days}d`;
    else
      label = new Date(closesAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
      });
  }
  return { label, tone };
}

const SCOPE_TO_MODE: Record<ListScope, PanelMode> = {
  all: "all",
  saved: "favorites",
  recent: "recents",
};

// The dense, sortable results table for the discover lens (replaces the old card
// list). Click a column header to sort; click a row to open its full detail (the
// detail replaces the table, mirroring the funding leaderboard's drill-in). Honors
// the All / Saved / Recent scope. Money lenses render the FundingCard instead.
export function GrantResultsList() {
  const {
    selectedGrantId,
    toggleSaved,
    selectGrant,
    getFilteredGrants,
    getSavedGrants,
    getRecentGrants,
    funders,
    listScope,
    sortBy,
    setSortBy,
  } = useGrantsStore();

  const rawGrants =
    listScope === "saved"
      ? getSavedGrants()
      : listScope === "recent"
        ? getRecentGrants()
        : getFilteredGrants();

  React.useEffect(() => {
    if (selectedGrantId && !rawGrants.some((g) => g.id === selectedGrantId)) {
      selectGrant(null);
    }
  }, [rawGrants, selectedGrantId, selectGrant]);

  const selected = selectedGrantId
    ? (rawGrants.find((g) => g.id === selectedGrantId) ?? null)
    : null;

  // Detail view replaces the table (drill-in / back), like the funding leaderboard.
  if (selected) {
    const funder = funders.find((f) => f.id === selected.funderId);
    return (
      <div className="h-full overflow-y-auto p-2">
        <GrantDetail
          grant={selected}
          funderName={funder?.name ?? ""}
          funderShort={funder?.shortName ?? ""}
          funderFaviconUrl={funder?.faviconUrl ?? ""}
          funderHQ={funder?.hq ?? ""}
          funderType={funder?.type ?? "unknown"}
          funderCountryName={funder?.countryName ?? ""}
          onClose={(e) => {
            e.stopPropagation();
            selectGrant(null);
          }}
          onToggleSaved={() => toggleSaved(selected.id)}
        />
      </div>
    );
  }

  const config = panelConfig[SCOPE_TO_MODE[listScope]];
  const EmptyIcon = config.emptyIcon;
  if (rawGrants.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-4 py-14 text-center">
        <EmptyIcon className="mb-2 size-8 text-muted-foreground" />
        <p className="text-sm font-medium">{config.emptyTitle}</p>
        <p className="mt-1 max-w-[260px] text-xs text-muted-foreground">
          {config.emptyDescription}
        </p>
      </div>
    );
  }

  const alphaActive = sortBy === "alpha-az" || sortBy === "alpha-za";
  return (
    <div className="h-full overflow-y-auto">
      <div className="text-xs">
        {/* Sticky, sortable header */}
        <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_minmax(0,68px)_auto_auto] items-center gap-x-2 border-b bg-background px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          <SortHeader
            label="Scheme"
            active={alphaActive}
            dir={sortBy === "alpha-za" ? "desc" : "asc"}
            onClick={() => setSortBy(sortBy === "alpha-az" ? "alpha-za" : "alpha-az")}
          />
          <span className="truncate">Funder</span>
          <SortHeader
            label="Amount"
            align="right"
            active={sortBy === "funding-largest"}
            dir="desc"
            onClick={() => setSortBy("funding-largest")}
          />
          <SortHeader
            label="Deadline"
            align="right"
            active={sortBy === "deadline-soonest"}
            dir="asc"
            onClick={() => setSortBy("deadline-soonest")}
          />
        </div>

        {rawGrants.map((grant) => {
          const funder = funders.find((f) => f.id === grant.funderId);
          return (
            <GrantTableRow
              key={grant.id}
              grant={grant}
              funderShort={funder?.shortName ?? ""}
              funderFaviconUrl={funder?.faviconUrl ?? ""}
              onClick={() => selectGrant(grant.id)}
            />
          );
        })}
      </div>
    </div>
  );
}

// ─── Sub-components ─────────────────────────────────────────────────────────

function GrantTableRow({
  grant,
  funderShort,
  funderFaviconUrl,
  onClick,
}: {
  grant: Grant;
  funderShort: string;
  funderFaviconUrl: string;
  onClick: () => void;
}) {
  const status = STATUS_META[grant.status];
  const amount = amountShort(grant.minAmount, grant.maxAmount, grant.currency);
  const dl = deadlineCell(grant.closesAt, grant.status, grant.applicationMode);
  return (
    <button
      type="button"
      onClick={onClick}
      title={grant.name}
      aria-label={`${grant.name} — ${status.label}; view details`}
      className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,68px)_auto_auto] items-center gap-x-2 border-b px-3 py-1.5 text-left transition-colors hover:bg-accent/50"
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span
          className={cn("size-1.5 shrink-0 rounded-full", status.dot)}
          aria-hidden
        />
        <FunderFavicon
          src={funderFaviconUrl}
          alt={funderShort}
          className="size-4 shrink-0 rounded-[3px] border bg-background"
        />
        <span className="truncate font-medium">{grant.name}</span>
      </span>
      <span className="truncate text-muted-foreground">{funderShort}</span>
      <span className="text-right tabular-nums">{amount}</span>
      <span
        className={cn(
          "whitespace-nowrap text-right tabular-nums",
          dl.tone === "danger" && "text-orange-600 dark:text-orange-400",
          dl.tone === "warn" && "text-amber-600 dark:text-amber-400",
          dl.tone === "muted" && "text-muted-foreground",
        )}
      >
        {dl.label}
      </span>
    </button>
  );
}

function SortHeader({
  label,
  active,
  dir,
  align,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  align?: "right";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-0.5 transition-colors hover:text-foreground",
        align === "right" && "justify-end",
        active && "text-foreground",
      )}
    >
      {label}
      {active &&
        (dir === "desc" ? (
          <ChevronDown className="size-3" />
        ) : (
          <ChevronUp className="size-3" />
        ))}
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CardFaviconBackdrop — port of dirstarter's <CardIcon> watermark.
//
// dirstarter source (components/common/card.tsx + grant-scheme-card.tsx):
//   <CardIcon>
//     <Favicon src={faviconUrl} title={...} />   // mix-blend-multiply / dark:mix-blend-normal
//   </CardIcon>
// where CardIcon = absolute inset-px overflow-clip rounded-sm opacity-10
//                  pointer-events-none, with child = -top-20 -right-20 -z-10
//                  size-60 rotate-12 mask-b-from-25 mask-l-from-25.
//
// We render the funder's OFFICIAL favicon (auto-derived from each funder's
// `website` via Google's S2 favicon service in mock-data/locations.ts).
// The <img> tag is used directly (rather than next/image) because the asset
// is purely decorative and we want zero LCP / config friction with the
// remotePatterns allowlist.
// ─────────────────────────────────────────────────────────────────────────────
function CardFaviconBackdrop({
  faviconUrl,
  alt,
  size = "card",
}: {
  faviconUrl: string;
  alt: string;
  size?: "card" | "detail";
}) {
  if (!faviconUrl) return null;
  return (
    <div
      aria-hidden="true"
      className={cn("gc-favicon-bg", size === "detail" && "gc-favicon-bg-detail")}
    >
      <div className="gc-favicon-bg-inner">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={faviconUrl}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="gc-favicon-bg-img"
          // If the favicon ever 404s we just hide the watermark — no
          // emoji fallback per product requirement.
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.visibility = "hidden";
          }}
          data-funder={alt}
        />
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// FunderFavicon — port of dirstarter's `<Favicon contained />` (used in the
// CardHeader inline tile next to the title). Renders the funder's official
// favicon in a contained tile that matches the existing card aesthetics.
// On image error, falls back to a neutral landmark glyph (NOT a country flag,
// per product requirement).
// ─────────────────────────────────────────────────────────────────────────────
function FunderFavicon({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [errored, setErrored] = React.useState(false);
  return (
    <div
      className={cn(
        "flex items-center justify-center overflow-hidden",
        className
      )}
    >
      {src && !errored ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt ? `${alt} logo` : "Funder logo"}
          width={32}
          height={32}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setErrored(true)}
          className="size-[60%] object-contain rounded-[3px] mix-blend-multiply dark:mix-blend-normal"
        />
      ) : (
        // Neutral landmark — never a country flag.
        <Building2 className="size-1/2 text-muted-foreground" aria-hidden />
      )}
    </div>
  );
}

function GrantDetail({
  grant,
  funderName,
  funderShort,
  funderFaviconUrl,
  funderHQ,
  funderType,
  funderCountryName,
  onClose,
  onToggleSaved,
}: {
  grant: Grant;
  funderName: string;
  funderShort: string;
  funderFaviconUrl: string;
  funderHQ: string;
  funderType: string;
  funderCountryName: string;
  onClose: (e: React.MouseEvent) => void;
  onToggleSaved: () => void;
}) {
  const [isOpening, setIsOpening] = React.useState(false);
  // Prose is not in the lean catalog; fetch it on demand for the detail card.
  const [prose, setProse] = React.useState(grant.prose);
  React.useEffect(() => {
    setProse(grant.prose);
    if (grant.prose) return;
    let cancelled = false;
    fetchGrantProse(grant.id).then((p) => {
      if (!cancelled) setProse(p);
    });
    return () => {
      cancelled = true;
    };
  }, [grant.id, grant.prose]);
  const dl = fmtDeadline(grant.closesAt, grant.status, grant.applicationMode);
  const status = STATUS_META[grant.status];
  const amountText = fmtAmountRange(grant.minAmount, grant.maxAmount, grant.currency);
  const instrumentLabel = INSTRUMENT_LABEL[grant.instrumentType];
  const applyHref = grant.applicationUrl ?? grant.url;
  const openSub = grant.opensAt
    ? `Opens ${new Date(grant.opensAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
    : grant.applicationMode === "rolling"
      ? "Rolling intake"
      : undefined;
  const amountSub = grant.fundingRatePct !== null
    ? `${grant.fundingRatePct}% of project costs`
    : undefined;

  const handleOpenPortal = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsOpening(true);
    setTimeout(() => {
      window.open(applyHref, "_blank", "noopener,noreferrer");
      setIsOpening(false);
    }, 350);
  };

  return (
    <div
      className={cn(
        "relative flex flex-col rounded-xl border-2 overflow-hidden card-inner-stroke",
        "border-foreground bg-accent"
      )}
    >
      {/* Favicon watermark — same backdrop as the list cards, scaled for the
          larger detail surface. Decorative; does not interfere with content. */}
      <CardFaviconBackdrop
        faviconUrl={funderFaviconUrl}
        alt={funderName}
        size="detail"
      />

      <div className="relative z-10 p-4">
        {/* Header */}
        <div className="flex items-start justify-between mb-3 gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <FunderFavicon
              src={funderFaviconUrl}
              alt={funderName}
              className="size-11 shrink-0 rounded-lg border bg-background"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-medium text-muted-foreground">
                  {funderShort}
                </span>
                <span className="text-muted-foreground">·</span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-1.5 py-0 text-[10px] font-medium",
                    status.cls
                  )}
                >
                  <span className={cn("inline-block size-1.5 rounded-full", status.dot)} />
                  {status.label}
                </span>
              </div>
              <h3 className="font-semibold text-base leading-tight mt-1">
                {grant.name}
              </h3>
              <p className="text-xs mt-1 text-muted-foreground">
                {instrumentLabel}
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 -mr-1 -mt-1"
            onClick={onClose}
            aria-label="Close grant detail"
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Funder row */}
        <div className="flex items-center gap-2 text-xs text-muted-foreground mb-3 pb-3 border-b">
          <Building2 className="size-3.5 shrink-0" />
          <span className="truncate">
            <span className="text-foreground font-medium">{funderName}</span>
            {funderHQ && (
              <>
                <span className="mx-1.5">·</span>
                <span>{funderHQ}</span>
              </>
            )}
            {funderCountryName && (
              <>
                <span className="mx-1.5">·</span>
                <span>{funderCountryName}</span>
              </>
            )}
            <span className="mx-1.5">·</span>
            <span className="capitalize">{funderType}</span>
          </span>
        </div>

        {/* Short description */}
        {grant.description && (
          <p className="text-sm leading-relaxed mb-4">{grant.description}</p>
        )}

        {/* Key metrics grid */}
        <div className="grid grid-cols-2 gap-2 mb-4">
          <MetricBox
            icon={CalendarClock}
            label="Deadline"
            value={dl.label}
            tone={dl.tone}
            sub={openSub}
          />
          {amountText ? (
            <MetricBox
              icon={Banknote}
              label="Funding amount"
              value={amountText}
              sub={amountSub}
            />
          ) : (
            <MetricBox
              icon={Banknote}
              label="Funding amount"
              value="Not stated"
              tone="muted"
            />
          )}
        </div>

        {/* About this scheme — full prose (lazy-loaded) */}
        {prose && prose !== grant.description && (
          <Section icon={ScrollText} title="About this scheme">
            <div className="text-xs leading-relaxed text-foreground/90 whitespace-pre-line">
              {prose}
            </div>
          </Section>
        )}

        {/* Documents (only when present in source) */}
        {grant.documents.length > 0 && (
          <Section icon={ScrollText} title="Documents">
            <ul className="space-y-1.5">
              {grant.documents.map((d, i) => (
                <li key={`${d.url}-${i}`} className="flex items-start gap-2 text-xs leading-relaxed">
                  <ChevronRight className="size-3.5 shrink-0 mt-0.5 text-foreground" />
                  <a
                    href={d.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-foreground hover:underline break-all"
                  >
                    {d.title || d.url}
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {/* Identifiers (only when present in source) */}
        {(grant.schemeCode || grant.program) && (
          <Section icon={Target} title="Identifiers">
            <div className="space-y-1 text-xs text-muted-foreground">
              {grant.program && (
                <div>
                  <span className="text-foreground/80 font-medium">Program:</span>{" "}
                  {grant.program}
                </div>
              )}
              {grant.schemeCode && (
                <div>
                  <span className="text-foreground/80 font-medium">Scheme code:</span>{" "}
                  <span className="tabular-nums">{grant.schemeCode}</span>
                </div>
              )}
            </div>
          </Section>
        )}

        {/* CTAs */}
        <div className="flex items-center gap-2 mt-4 pt-3 border-t">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 transition-transform duration-150 active:scale-[0.96]"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSaved();
            }}
            aria-pressed={grant.isSaved}
          >
            <Bookmark
              className={cn(
                "size-4 mr-2 transition-colors duration-150",
                grant.isSaved && "fill-foreground text-foreground"
              )}
            />
            {grant.isSaved ? "Saved" : "Watchlist"}
          </Button>
          <Button
            size="sm"
            className="flex-1 transition-transform duration-150 active:scale-[0.96]"
            onClick={handleOpenPortal}
            disabled={isOpening}
          >
            {isOpening ? (
              <Loader2 className="size-4 mr-2 animate-spin" />
            ) : (
              <ExternalLink className="size-4 mr-2" />
            )}
            {grant.status === "upcoming" ? "Funder portal" : "Apply"}
          </Button>
        </div>

        {/* AI connector hint */}
        <div className="mt-3 p-2.5 rounded-md border border-dashed border-border bg-muted/40">
          <div className="flex items-start gap-2">
            <Sparkles className="size-3.5 mt-0.5 text-foreground shrink-0" />
            <div className="text-[11px] leading-relaxed text-muted-foreground">
              Open this scheme in your AI assistant via the{" "}
              <span className="font-medium text-foreground">OpenSubsidies connector</span>{" "}
              to auto-match your company and draft a tailored application.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-4">
      <h4 className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground font-medium mb-2">
        <Icon className="size-3" />
        {title}
      </h4>
      {children}
    </div>
  );
}

function MetricBox({
  icon: Icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  sub?: string;
  tone?: "danger" | "warn" | "ok" | "muted";
}) {
  return (
    <div className="rounded-md border bg-background p-2.5">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
        <Icon className="size-3" />
        {label}
      </div>
      <div
        className={cn(
          "font-semibold text-sm leading-tight mt-1.5 tabular-nums",
          tone === "danger" && "text-orange-600 dark:text-orange-400",
          tone === "warn" && "text-amber-600 dark:text-amber-400"
        )}
      >
        {value}
      </div>
      {sub && (
        <div className="text-[10px] text-muted-foreground mt-0.5">{sub}</div>
      )}
    </div>
  );
}

