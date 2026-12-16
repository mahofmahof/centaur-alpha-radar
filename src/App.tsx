import { useCallback, useEffect, useMemo, useState } from "react";
import {
  API_KEY_STORAGE,
  type CentaurDataset,
  fetchLiveDataset,
  getSnapshotDataset,
} from "./lib/centaur";
import {
  type FilterState,
  computeAnalytics,
  formatBriefingMarkdown,
  formatPrice,
} from "./lib/analytics";

function timeAgo(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function regimeClass(regime: string): string {
  if (regime === "CROWDED LONG" || regime === "BULLISH BIAS") return "badge-long";
  if (regime === "CROWDED SHORT" || regime === "BEARISH BIAS") return "badge-short";
  return "badge-battle";
}

export default function App() {
  const [dataset, setDataset] = useState<CentaurDataset>(() => getSnapshotDataset());
  const [apiKey, setApiKey] = useState<string>(() => {
    try {
      return window.localStorage.getItem(API_KEY_STORAGE) || "";
    } catch {
      return "";
    }
  });
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [keyInput, setKeyInput] = useState(apiKey);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [activeTab, setActiveTab] = useState<"tape" | "positions" | "briefing">("tape");
  const [copied, setCopied] = useState(false);

  const [filters, setFilters] = useState<FilterState>({
    platform: "ALL",
    hideAssumed: true,
    hideRetrospective: true,
    search: "",
    selectedAssetId: null,
  });

  const refreshLive = useCallback(async (keyToUse: string) => {
    const clean = keyToUse.trim();
    if (!clean) {
      setDataset(getSnapshotDataset());
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const live = await fetchLiveDataset(clean);
      setDataset(live);
    } catch (e: unknown) {
      setError((e as Error).message || "Failed to fetch live Centaur API");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (apiKey) refreshLive(apiKey);
  }, [apiKey, refreshLive]);

  useEffect(() => {
    if (!apiKey || !autoRefresh) return;
    const t = setInterval(() => refreshLive(apiKey), 30_000);
    return () => clearInterval(t);
  }, [apiKey, autoRefresh, refreshLive]);

  const summary = useMemo(() => computeAnalytics(dataset, filters), [dataset, filters]);
  const briefingMd = useMemo(() => formatBriefingMarkdown(summary, dataset), [summary, dataset]);

  const netSkew = useMemo(() => {
    const tot = summary.longCount + summary.shortCount;
    if (tot === 0) return 0;
    return Math.round(((summary.longCount - summary.shortCount) / tot) * 100);
  }, [summary.longCount, summary.shortCount]);

  const handleSaveKey = () => {
    const clean = keyInput.trim();
    try {
      if (clean) window.localStorage.setItem(API_KEY_STORAGE, clean);
      else window.localStorage.removeItem(API_KEY_STORAGE);
    } catch {
      // ignore storage errors
    }
    setApiKey(clean);
    setShowKeyModal(false);
    if (!clean) setDataset(getSnapshotDataset());
  };

  const handleCopyBriefing = async () => {
    try {
      await navigator.clipboard.writeText(briefingMd);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-dot" />
          <div>
            <h1>CENTAUR ALPHA RADAR</h1>
            <p className="subtitle">
              Real-Time Social Signal Conviction, Battleground Divergence &amp; Position Terminal
            </p>
          </div>
        </div>

        <div className="top-actions">
          <span className={`mode-pill ${dataset.mode === "live" ? "mode-live" : "mode-snap"}`}>
            {dataset.mode === "live" ? "LIVE API · v2" : "VERIFIED SNAPSHOT · v2"}
          </span>
          {dataset.mode === "live" && (
            <button
              className="btn btn-ghost"
              onClick={() => refreshLive(apiKey)}
              disabled={loading}
            >
              {loading ? "Syncing..." : "Refresh"}
            </button>
          )}
          <button className="btn btn-primary" onClick={() => setShowKeyModal(true)}>
            {apiKey ? "API Key Connected" : "Connect Live API Key"}
          </button>
        </div>
      </header>

      {error && (
        <div className="error-banner">
          <span>{error}</span>
          <button className="btn btn-ghost" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <section className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">MARKET SKEW</span>
          <span className={`kpi-val ${netSkew >= 0 ? "txt-long" : "txt-short"}`}>
            {netSkew >= 0 ? `+${netSkew}` : netSkew}
          </span>
          <span className="kpi-sub">
            {summary.longCount} Long vs {summary.shortCount} Short signals
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">TRACKED ASSETS</span>
          <span className="kpi-val">{summary.assets.length}</span>
          <span className="kpi-sub">
            {summary.battlegrounds.length} Battleground / Split assets
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">ACTIVE TRADERS</span>
          <span className="kpi-val">{summary.activeTraders}</span>
          <span className="kpi-sub">X + Telegram verified calls</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">DATA FRESHNESS</span>
          <span className="kpi-val">{timeAgo(dataset.capturedAt)}</span>
          <span className="kpi-sub">
            {dataset.mode === "live"
              ? autoRefresh
                ? "Auto-sync every 30s"
                : "Manual refresh"
              : "Real Dec 16 Centaur v2 capture"}
          </span>
        </div>
      </section>

      <section className="toolbar">
        <input
          className="search-input"
          placeholder="Search symbol, trader, or signal text (e.g. TAO, BTC, SPX, degentrading)..."
          value={filters.search}
          onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
        />

        <div className="seg-group">
          {(["ALL", "TELEGRAM", "X"] as const).map((p) => (
            <button
              key={p}
              className={`seg-btn ${filters.platform === p ? "seg-active" : ""}`}
              onClick={() => setFilters((f) => ({ ...f, platform: p }))}
            >
              {p}
            </button>
          ))}
        </div>

        <label className="chk">
          <input
            type="checkbox"
            checked={filters.hideAssumed}
            onChange={(e) => setFilters((f) => ({ ...f, hideAssumed: e.target.checked }))}
          />
          Hide assumed
        </label>

        <label className="chk">
          <input
            type="checkbox"
            checked={filters.hideRetrospective}
            onChange={(e) => setFilters((f) => ({ ...f, hideRetrospective: e.target.checked }))}
          />
          Hide retrospective
        </label>

        {filters.selectedAssetId !== null && (
          <button
            className="btn btn-ghost"
            onClick={() => setFilters((f) => ({ ...f, selectedAssetId: null }))}
          >
            Clear Asset Filter ×
          </button>
        )}
      </section>

      <main className="main-grid">
        {/* LEFT PANEL: ASSET CONVICTION & DIVERGENCE HEATMAP */}
        <aside className="panel heatmap-panel">
          <div className="panel-head">
            <h2>Asset Conviction &amp; Divergence</h2>
            <span className="muted">Click an asset to filter</span>
          </div>
          <div className="asset-list">
            {summary.assets.slice(0, 24).map((a) => {
              const total = Math.max(1, a.longs + a.shorts);
              const longPct = Math.round((a.longs / total) * 100);
              const selected = filters.selectedAssetId === a.assetId;
              return (
                <button
                  key={a.assetId}
                  className={`asset-row ${selected ? "asset-row-selected" : ""}`}
                  onClick={() =>
                    setFilters((f) => ({
                      ...f,
                      selectedAssetId: f.selectedAssetId === a.assetId ? null : a.assetId,
                    }))
                  }
                >
                  <div className="asset-row-top">
                    <div className="asset-id">
                      {a.logoUrl ? (
                        <img src={a.logoUrl} alt={a.symbol} className="asset-logo" />
                      ) : (
                        <div className="asset-logo-fallback">{a.symbol.slice(0, 2)}</div>
                      )}
                      <div>
                        <div className="asset-sym">{a.symbol}</div>
                        <div className="asset-name">{a.name}</div>
                      </div>
                    </div>
                    <span className={`badge ${regimeClass(a.regime)}`}>{a.regime}</span>
                  </div>

                  <div className="bar-track">
                    <div className="bar-long" style={{ width: `${longPct}%` }} />
                    <div className="bar-short" style={{ width: `${100 - longPct}%` }} />
                  </div>

                  <div className="asset-row-meta">
                    <span>
                      <strong className="txt-long">{a.longs}L</strong> /{" "}
                      <strong className="txt-short">{a.shorts}S</strong>
                      {a.closes > 0 ? ` · ${a.closes} close` : ""}
                    </span>
                    <span>{formatPrice(a.latestPrice, a.quoteSymbol)}</span>
                    <span>{a.uniqueTraders} trader(s)</span>
                  </div>
                </button>
              );
            })}
            {summary.assets.length === 0 && (
              <div className="empty-state">No assets match the current filters.</div>
            )}
          </div>
        </aside>

        {/* RIGHT PANEL: SIGNAL TAPE / POSITIONS / BRIEFING */}
        <section className="panel content-panel">
          <div className="panel-head">
            <div className="tabs">
              <button
                className={`tab ${activeTab === "tape" ? "tab-active" : ""}`}
                onClick={() => setActiveTab("tape")}
              >
                Live Signal Tape ({summary.filteredFeed.length})
              </button>
              <button
                className={`tab ${activeTab === "positions" ? "tab-active" : ""}`}
                onClick={() => setActiveTab("positions")}
              >
                Positions &amp; Returns ({summary.filteredPositions.length})
              </button>
              <button
                className={`tab ${activeTab === "briefing" ? "tab-active" : ""}`}
                onClick={() => setActiveTab("briefing")}
              >
                Alpha Briefing / Bot Export
              </button>
            </div>
          </div>

          {activeTab === "tape" && (
            <div className="feed-list">
              {summary.filteredFeed.map((item) => {
                const traderInfo = item.trader ? summary.traderMap.get(item.trader.id) : undefined;
                const audience = traderInfo?.source?.audienceCount;
                const platform = (item.source?.platform || "SOCIAL").toUpperCase();
                return (
                  <article key={item.id} className="feed-card">
                    <div className="feed-head">
                      <div className="trader-box">
                        {item.trader?.avatarUrl ? (
                          <img
                            src={item.trader.avatarUrl}
                            alt={item.trader.name}
                            className="avatar"
                          />
                        ) : (
                          <div className="avatar-fallback">
                            {(item.trader?.name || "?").slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="trader-name">
                            {item.trader?.name || "Unknown Trader"}
                            <span className="plat-tag">{platform}</span>
                            {audience ? (
                              <span className="aud-tag">
                                {audience.toLocaleString()} reach
                              </span>
                            ) : null}
                          </div>
                          <div className="muted">{timeAgo(item.writtenAt)}</div>
                        </div>
                      </div>
                      {item.source?.url && (
                        <a
                          href={item.source.url}
                          target="_blank"
                          rel="noreferrer"
                          className="source-link"
                        >
                          Source ↗
                        </a>
                      )}
                    </div>

                    {(item.events?.length || 0) > 0 && (
                      <div className="event-pills">
                        {item.events!.map((ev) => (
                          <span
                            key={ev.id}
                            className={`ev-pill ${
                              ev.type === "close"
                                ? "ev-close"
                                : ev.direction === "long"
                                  ? "ev-long"
                                  : "ev-short"
                            }`}
                          >
                            {ev.type.toUpperCase()} {ev.direction.toUpperCase()}{" "}
                            <strong>{ev.asset?.symbol || `#${ev.assetId}`}</strong> @{" "}
                            {formatPrice(ev.price, ev.quoteSymbol || "USD")}
                            {ev.assumed ? " (assumed)" : ""}
                          </span>
                        ))}
                      </div>
                    )}

                    {item.source?.text && (
                      <p className="feed-text">
                        {item.source.text.length > 420
                          ? `${item.source.text.slice(0, 420)}…`
                          : item.source.text}
                      </p>
                    )}
                  </article>
                );
              })}
              {summary.filteredFeed.length === 0 && (
                <div className="empty-state">No feed signals match your current filters.</div>
              )}
            </div>
          )}

          {activeTab === "positions" && (
            <div className="table-wrap">
              <table className="pos-table">
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th>Direction</th>
                    <th>Trader</th>
                    <th>Entry Price</th>
                    <th>1D</th>
                    <th>7D</th>
                    <th>30D</th>
                    <th>Opened</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.filteredPositions.slice(0, 50).map((pos) => {
                    const asset = summary.assetMap.get(pos.assetId);
                    const trader = summary.traderMap.get(pos.traderId);
                    const fmtRet = (w: string) => {
                      const p = pos.timeBasedPerformances?.[w];
                      if (!p || p.returnPercentage === null || p.returnPercentage === undefined) {
                        return <span className="muted">{p?.status === "too_young" ? "new" : "—"}</span>;
                      }
                      const v = p.returnPercentage;
                      return (
                        <span className={v >= 0 ? "txt-long" : "txt-short"}>
                          {v >= 0 ? `+${v.toFixed(2)}%` : `${v.toFixed(2)}%`}
                        </span>
                      );
                    };
                    return (
                      <tr key={pos.id}>
                        <td>
                          <strong>{asset?.symbol || `ASSET#${pos.assetId}`}</strong>
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              pos.direction === "long" ? "badge-long" : "badge-short"
                            }`}
                          >
                            {pos.direction.toUpperCase()}
                          </span>
                        </td>
                        <td>{trader?.name || `Trader #${pos.traderId}`}</td>
                        <td>{formatPrice(pos.openPrice, pos.quoteSymbol || "USD")}</td>
                        <td>{fmtRet("1D")}</td>
                        <td>{fmtRet("7D")}</td>
                        <td>{fmtRet("30D")}</td>
                        <td className="muted">{timeAgo(pos.openAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === "briefing" && (
            <div className="briefing-wrap">
              <div className="briefing-actions">
                <p className="muted">
                  Ready-to-pipe intelligence summary for Telegram bots, Discord channels, or trading
                  agents. Also available via CLI: <code>CENTAUR_API_KEY=... npm run briefing</code>
                </p>
                <button className="btn btn-primary" onClick={handleCopyBriefing}>
                  {copied ? "Copied!" : "Copy Markdown Briefing"}
                </button>
              </div>
              <pre className="briefing-pre">{briefingMd}</pre>
            </div>
          )}
        </section>
      </main>

      {showKeyModal && (
        <div className="modal-backdrop" onClick={() => setShowKeyModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Connect Centaur v2 Live API</h3>
            <p className="muted">
              Enter your self-serve Centaur API key (<code>app.centaur.io → User Settings → API Keys</code>).
              Stored strictly in your browser&apos;s <code>localStorage</code> and sent directly to{" "}
              <code>https://api.centaur.io/v2</code> over CORS. Leave empty to use the bundled Dec
              16 verified snapshot.
            </p>
            <input
              type="password"
              className="search-input"
              placeholder="Paste x-api-key..."
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
            />
            <label className="chk" style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              Auto-refresh live feed every 30s
            </label>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setShowKeyModal(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleSaveKey}>
                Save &amp; Sync
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
