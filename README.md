# Centaur Alpha Radar — Real-Time Social Signal Conviction & Divergence Terminal

> Built for the **Centaur Builder Challenge** on top of the live **Centaur v2 REST API** (`/v2/feed`, `/v2/positions`, `/v2/events`, `/v2/traders`).

- **Live Web Terminal:** https://mahofmahof.github.io/centaur-alpha-radar/
- **API Integration:** Direct browser-to-API CORS connection to `https://api.centaur.io/v2` (`x-api-key`) + bundled verified Dec 16, 2026 live capture for instant zero-config preview + zero-dependency Node.js CLI briefing tool.

## What It Does
Social trading feeds are noisy. **Centaur Alpha Radar** transforms raw Centaur v2 trader streams from X and Telegram into actionable positioning intelligence:
1. **Asset Conviction & Divergence Heatmap:** Aggregates live `/v2/feed`, `/v2/events`, and `/v2/positions` per asset into a `-100` to `+100` Conviction Score and automatically classifies each ticker into `CROWDED LONG`, `CROWDED SHORT`, `BATTLEGROUND` (split high-conviction disagreement), `BULLISH BIAS`, or `BEARISH BIAS`.
2. **Signal Quality Filters:** One-click toggles to strip out `assumed` and `retrospective` events, filter by platform (`TELEGRAM` / `X`), or drill into a specific ticker.
3. **Verified Signal Tape & Positions Performance:** Inspect extracted `OPEN LONG` / `OPEN SHORT` / `CLOSE` events with exact entry quotes alongside `1D / 7D / 30D` position return windows and direct links to the original X/Telegram posts.
4. **Bot & Agent Briefing Export (Web + CLI):** Generates a ready-to-pipe Markdown/JSON briefing for Telegram/Discord bots or automated trading agents.

## Quick Start

### 1. Web Terminal
```bash
npm install
npm run dev
```
Click **Connect Live API Key** in the top bar and paste your free self-serve key from `https://app.centaur.io` → *User Settings → API Keys* (stored strictly in browser `localStorage`, never sent to any third-party server).

### 2. Zero-Dependency CLI Briefing Tool
```bash
CENTAUR_API_KEY=your_key npm run briefing
# Or structured JSON output for trading agents / bots:
CENTAUR_API_KEY=your_key node cli/alpha-briefing.mjs --json
```
