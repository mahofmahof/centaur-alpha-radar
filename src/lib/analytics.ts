import type {
  CentaurAsset,
  CentaurDataset,
  CentaurFeedEvent,
  CentaurFeedItem,
  CentaurPosition,
  CentaurTrader,
} from "./centaur";

export interface AssetConviction {
  assetId: number;
  symbol: string;
  name: string;
  logoUrl?: string | null;
  longs: number;
  shorts: number;
  closes: number;
  uniqueTraders: number;
  convictionScore: number; // -100 to +100
  regime: "CROWDED LONG" | "CROWDED SHORT" | "BATTLEGROUND" | "BULLISH BIAS" | "BEARISH BIAS";
  latestPrice: number | null;
  quoteSymbol: string;
  latestAt: string;
  topTraderNames: string[];
}

export interface FilterState {
  platform: "ALL" | "TELEGRAM" | "X";
  hideAssumed: boolean;
  hideRetrospective: boolean;
  search: string;
  selectedAssetId: number | null;
}

export interface AnalyticsSummary {
  assets: AssetConviction[];
  assetMap: Map<number, CentaurAsset>;
  traderMap: Map<number, CentaurTrader>;
  filteredFeed: CentaurFeedItem[];
  filteredPositions: CentaurPosition[];
  totalEvents: number;
  longCount: number;
  shortCount: number;
  activeTraders: number;
  battlegrounds: AssetConviction[];
  bullishLeaders: AssetConviction[];
  bearishLeaders: AssetConviction[];
}

export function computeAnalytics(data: CentaurDataset, filters: FilterState): AnalyticsSummary {
  const assetMap = new Map<number, CentaurAsset>();
  const traderMap = new Map<number, CentaurTrader>();

  for (const t of data.traders) {
    traderMap.set(t.id, t);
  }
  for (const item of data.feed) {
    if (item.trader && !traderMap.has(item.trader.id)) {
      traderMap.set(item.trader.id, {
        id: item.trader.id,
        name: item.trader.name,
        slug: item.trader.slug,
        avatarUrl: item.trader.avatarUrl,
        source: { platform: item.source?.platform },
      });
    }
    for (const ev of item.events ?? []) {
      if (ev.asset) assetMap.set(ev.asset.id, ev.asset);
    }
    for (const vw of item.views ?? []) {
      if (vw.asset) assetMap.set(vw.asset.id, vw.asset);
    }
  }

  const q = filters.search.trim().toLowerCase();

  const passesEventQuality = (ev: CentaurFeedEvent) => {
    if (filters.hideAssumed && ev.assumed) return false;
    if (filters.hideRetrospective && ev.retrospective) return false;
    return true;
  };

  const filteredFeed = data.feed.filter((item) => {
    const plat = (item.source?.platform || "").toUpperCase();
    if (filters.platform !== "ALL" && plat !== filters.platform) return false;
    if (filters.selectedAssetId !== null) {
      const hasAsset =
        (item.events ?? []).some((e) => e.assetId === filters.selectedAssetId) ||
        (item.views ?? []).some((v) => v.assetId === filters.selectedAssetId);
      if (!hasAsset) return false;
    }
    if (q) {
      const text = (item.source?.text || "").toLowerCase();
      const tName = (item.trader?.name || "").toLowerCase();
      const syms = (item.events ?? [])
        .map((e) => `${e.asset?.symbol || ""} ${e.asset?.name || ""}`.toLowerCase())
        .join(" ");
      if (!text.includes(q) && !tName.includes(q) && !syms.includes(q)) return false;
    }
    return true;
  });

  // Aggregate conviction per asset from feed events + global events + positions
  type Bucket = {
    assetId: number;
    longs: number;
    shorts: number;
    closes: number;
    traders: Set<number>;
    latestPrice: number | null;
    quoteSymbol: string;
    latestAt: string;
  };
  const buckets = new Map<number, Bucket>();
  const ensureBucket = (assetId: number) => {
    let b = buckets.get(assetId);
    if (!b) {
      b = {
        assetId,
        longs: 0,
        shorts: 0,
        closes: 0,
        traders: new Set<number>(),
        latestPrice: null,
        quoteSymbol: "USD",
        latestAt: "",
      };
      buckets.set(assetId, b);
    }
    return b;
  };

  const seenEventIds = new Set<number>();
  const ingestEvent = (ev: CentaurFeedEvent) => {
    if (seenEventIds.has(ev.id) || !passesEventQuality(ev)) return;
    seenEventIds.add(ev.id);
    const b = ensureBucket(ev.assetId);
    b.traders.add(ev.traderId);
    if (ev.type === "close") {
      b.closes += 1;
    } else if (ev.direction === "long") {
      b.longs += 1;
    } else if (ev.direction === "short") {
      b.shorts += 1;
    }
    if (!b.latestAt || ev.timeOfEvent > b.latestAt) {
      b.latestAt = ev.timeOfEvent;
      if (typeof ev.price === "number" && ev.price > 0) {
        b.latestPrice = ev.price;
      }
      if (ev.quoteSymbol) b.quoteSymbol = ev.quoteSymbol;
    }
  };

  for (const item of filteredFeed) {
    for (const ev of item.events ?? []) ingestEvent(ev);
  }
  if (filters.platform === "ALL" && !q) {
    for (const ev of data.events) ingestEvent(ev);
  }

  for (const pos of data.positions) {
    const b = ensureBucket(pos.assetId);
    b.traders.add(pos.traderId);
    if (pos.direction === "long") b.longs += 1;
    else if (pos.direction === "short") b.shorts += 1;
    if (!b.latestAt || pos.openAt > b.latestAt) {
      b.latestAt = pos.openAt;
      if (typeof pos.openPrice === "number" && pos.openPrice > 0) b.latestPrice = pos.openPrice;
      if (pos.quoteSymbol) b.quoteSymbol = pos.quoteSymbol;
    }
  }

  const assets: AssetConviction[] = [];
  let totalLongs = 0;
  let totalShorts = 0;
  const globalTraders = new Set<number>();

  for (const b of buckets.values()) {
    const directional = b.longs + b.shorts;
    totalLongs += b.longs;
    totalShorts += b.shorts;
    for (const tid of b.traders) globalTraders.add(tid);

    const score = directional > 0 ? Math.round(((b.longs - b.shorts) / directional) * 100) : 0;
    let regime: AssetConviction["regime"] = "BATTLEGROUND";
    if (directional >= 2 && b.longs > 0 && b.shorts > 0 && Math.abs(score) <= 35) {
      regime = "BATTLEGROUND";
    } else if (score >= 70 && b.longs >= 2) {
      regime = "CROWDED LONG";
    } else if (score <= -70 && b.shorts >= 2) {
      regime = "CROWDED SHORT";
    } else if (score > 0) {
      regime = "BULLISH BIAS";
    } else if (score < 0) {
      regime = "BEARISH BIAS";
    }

    const meta = assetMap.get(b.assetId);
    const symbol = meta?.symbol || `ASSET#${b.assetId}`;
    const name = meta?.name || `Asset #${b.assetId}`;

    const topTraderNames = Array.from(b.traders)
      .slice(0, 4)
      .map((id) => traderMap.get(id)?.name || `Trader #${id}`);

    assets.push({
      assetId: b.assetId,
      symbol,
      name,
      logoUrl: meta?.logoUrl,
      longs: b.longs,
      shorts: b.shorts,
      closes: b.closes,
      uniqueTraders: b.traders.size,
      convictionScore: score,
      regime,
      latestPrice: b.latestPrice,
      quoteSymbol: b.quoteSymbol,
      latestAt: b.latestAt,
      topTraderNames,
    });
  }

  assets.sort((a, b) => {
    const actA = a.longs + a.shorts + a.closes;
    const actB = b.longs + b.shorts + b.closes;
    if (actB !== actA) return actB - actA;
    return b.uniqueTraders - a.uniqueTraders;
  });

  const filteredPositions = data.positions.filter((p) => {
    if (filters.selectedAssetId !== null && p.assetId !== filters.selectedAssetId) return false;
    if (q) {
      const a = assetMap.get(p.assetId);
      const t = traderMap.get(p.traderId);
      const hay = `${a?.symbol || ""} ${a?.name || ""} ${t?.name || ""} ${p.direction}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return {
    assets,
    assetMap,
    traderMap,
    filteredFeed,
    filteredPositions,
    totalEvents: seenEventIds.size,
    longCount: totalLongs,
    shortCount: totalShorts,
    activeTraders: globalTraders.size,
    battlegrounds: assets.filter((a) => a.regime === "BATTLEGROUND").slice(0, 5),
    bullishLeaders: assets.filter((a) => a.convictionScore >= 50).slice(0, 5),
    bearishLeaders: assets.filter((a) => a.convictionScore <= -50).slice(0, 5),
  };
}

export function formatPrice(price?: number | null, quote = "USD"): string {
  if (price === null || price === undefined || Number.isNaN(price)) return "—";
  const prefix = quote === "USD" || quote === "USDT" || quote === "USDC" ? "$" : "";
  const formatted =
    price >= 1000
      ? price.toLocaleString("en-US", { maximumFractionDigits: 2 })
      : price >= 1
        ? price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })
        : price.toPrecision(4);
  return `${prefix}${formatted}${prefix ? "" : ` ${quote}`}`;
}

export function formatBriefingMarkdown(summary: AnalyticsSummary, data: CentaurDataset): string {
  const lines: string[] = [
    `# Centaur Alpha Radar Briefing (${new Date(data.capturedAt).toUTCString()})`,
    `Mode: **${data.mode.toUpperCase()}** | Directional Signals: **${summary.longCount} Long / ${summary.shortCount} Short** | Active Traders: **${summary.activeTraders}**`,
    "",
    "## Top Bullish Conviction",
  ];
  for (const a of summary.bullishLeaders) {
    lines.push(
      `- **${a.symbol}** (${a.regime}, score ${a.convictionScore > 0 ? "+" : ""}${a.convictionScore}): ${a.longs}L / ${a.shorts}S across ${a.uniqueTraders} trader(s) @ ${formatPrice(a.latestPrice, a.quoteSymbol)}`,
    );
  }
  if (!summary.bullishLeaders.length) lines.push("- None in current filter window");

  lines.push("", "## Top Bearish Conviction");
  for (const a of summary.bearishLeaders) {
    lines.push(
      `- **${a.symbol}** (${a.regime}, score ${a.convictionScore}): ${a.longs}L / ${a.shorts}S across ${a.uniqueTraders} trader(s) @ ${formatPrice(a.latestPrice, a.quoteSymbol)}`,
    );
  }
  if (!summary.bearishLeaders.length) lines.push("- None in current filter window");

  lines.push("", "## Battleground / Contrarian Divergence Assets");
  for (const a of summary.battlegrounds) {
    lines.push(
      `- **${a.symbol}** (SPLIT ${a.longs}L vs ${a.shorts}S, traders: ${a.topTraderNames.join(", ")})`,
    );
  }
  if (!summary.battlegrounds.length) lines.push("- No high-dispersion battlegrounds right now");

  return lines.join("\n");
}
