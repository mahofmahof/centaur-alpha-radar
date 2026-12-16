#!/usr/bin/env node
/**
 * Centaur Alpha Radar — Zero-dependency CLI Briefing Tool
 * Queries live Centaur v2 API (/v2/feed, /v2/positions, /v2/events, /v2/traders)
 * and outputs a structured Smart-Money Conviction & Divergence Briefing (text or --json).
 *
 * Usage:
 *   CENTAUR_API_KEY=your_key node cli/alpha-briefing.mjs
 *   CENTAUR_API_KEY=your_key node cli/alpha-briefing.mjs --json
 */

const API_BASE = "https://api.centaur.io/v2";
const apiKey = process.env.CENTAUR_API_KEY || process.env.CENTAUR_API;
const asJson = process.argv.includes("--json");

if (!apiKey) {
  console.error("Missing CENTAUR_API_KEY (or CENTAUR_API) environment variable.");
  console.error("Get a free self-serve API key at https://app.centaur.io -> User Settings -> API Keys");
  process.exit(1);
}

async function get(path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "x-api-key": apiKey.trim(), Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}`);
  const data = await res.json();
  return data?.data?.results ?? [];
}

async function main() {
  const [feed, positions, events, traders] = await Promise.all([
    get("/feed?limit=40"),
    get("/positions?limit=60"),
    get("/events?limit=60"),
    get("/traders?limit=50"),
  ]);

  const assetNames = new Map();
  const traderNames = new Map();
  for (const t of traders) traderNames.set(t.id, t.name);
  for (const f of feed) {
    if (f.trader) traderNames.set(f.trader.id, f.trader.name);
    for (const ev of f.events ?? []) {
      if (ev.asset) assetNames.set(ev.asset.id, `${ev.asset.symbol} (${ev.asset.name})`);
    }
  }

  const buckets = new Map();
  const bump = (assetId, dir, traderId, price, quote) => {
    const b = buckets.get(assetId) || {
      assetId,
      label: assetNames.get(assetId) || `ASSET#${assetId}`,
      longs: 0,
      shorts: 0,
      traders: new Set(),
      latestPrice: null,
      quote: quote || "USD",
    };
    if (dir === "long") b.longs++;
    else if (dir === "short") b.shorts++;
    b.traders.add(traderNames.get(traderId) || `Trader#${traderId}`);
    if (typeof price === "number" && price > 0) b.latestPrice = price;
    buckets.set(assetId, b);
  };

  for (const ev of events) {
    if (ev.type !== "close" && !ev.assumed && !ev.retrospective) {
      bump(ev.assetId, ev.direction, ev.traderId, ev.price, ev.quoteSymbol);
    }
  }
  for (const pos of positions) {
    bump(pos.assetId, pos.direction, pos.traderId, pos.openPrice, pos.quoteSymbol);
  }

  const ranked = Array.from(buckets.values())
    .map((b) => {
      const total = b.longs + b.shorts;
      const score = total > 0 ? Math.round(((b.longs - b.shorts) / total) * 100) : 0;
      const regime =
        total >= 2 && b.longs > 0 && b.shorts > 0 && Math.abs(score) <= 35
          ? "BATTLEGROUND"
          : score >= 70 && b.longs >= 2
            ? "CROWDED LONG"
            : score <= -70 && b.shorts >= 2
              ? "CROWDED SHORT"
              : score > 0
                ? "BULLISH"
                : "BEARISH";
      return {
        assetId: b.assetId,
        asset: b.label,
        longs: b.longs,
        shorts: b.shorts,
        score,
        regime,
        latestPrice: b.latestPrice,
        quote: b.quote,
        traders: Array.from(b.traders).slice(0, 5),
      };
    })
    .sort((a, b) => b.longs + b.shorts - (a.longs + a.shorts));

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          counts: { feed: feed.length, positions: positions.length, events: events.length, traders: traders.length },
          topSignals: ranked.slice(0, 15),
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(`\n=== CENTAUR ALPHA RADAR — LIVE BRIEFING (${new Date().toUTCString()}) ===`);
  console.log(`Fetched: ${feed.length} feed items | ${positions.length} positions | ${events.length} events | ${traders.length} traders\n`);
  console.log("TOP CONVICTION & DIVERGENCE ASSETS:");
  for (const r of ranked.slice(0, 12)) {
    const px = r.latestPrice ? `${r.latestPrice.toPrecision(5)} ${r.quote}` : "n/a";
    console.log(
      `  ${r.asset.padEnd(28)} | ${r.regime.padEnd(13)} | ${String(r.longs).padStart(2)}L / ${String(r.shorts).padStart(2)}S (score ${r.score >= 0 ? "+" : ""}${r.score}) | px=${px} | ${r.traders.join(", ")}`,
    );
  }
}

main().catch((err) => {
  console.error("[ERROR]", err.message);
  process.exit(1);
});
