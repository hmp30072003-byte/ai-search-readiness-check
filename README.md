# ai-search-readiness-check

Zero-dependency Node.js CLI to audit any B2B domain's technical AI-search (GEO) readiness in seconds.

Maintained by [Aevura Technologies](https://aevuratech.in) — fixed-scope AI-search citation audits and technical authority sprints.

## What It Checks

1. **`robots.txt` AI Crawler Policy:** Explicitly evaluates `GPTBot`, `OAI-SearchBot`, `PerplexityBot`, `ClaudeBot`, and `Google-Extended` (including wildcard fallback and `/api/` disallow checks).
2. **`/llms.txt` & `/sitemap.xml` Discovery:** Checks HTTP status, line counts, and sitemap URL coverage.
3. **SSR Text-to-Script Ratio:** Computes visible server-rendered text characters relative to inline/script tag payload size to flag client-side JS shells that headless crawlers miss.
4. **JSON-LD Entity Graph (`application/ld+json`) & Canonical Tag:** Extracts embedded schema `@type` entities (flattening `@graph` arrays) and verifies `<link rel="canonical">`.

## Quick Start

Requires Node.js 18+ (zero external npm packages).

```bash
node check.mjs aevuratech.in
node check.mjs posthog.com
node check.mjs betterstack.com
```

## Example Output

```markdown
# AI Search (GEO) Readiness Scorecard — https://aevuratech.in
**Overall Readiness Score:** **96+/100** | **Homepage HTTP:** 200

| Signal | Observed Status | Details |
|---|---|---|
| `robots.txt` (GPTBot) | PASS | ALLOWED (explicit, /api disallowed) |
| `robots.txt` (OAI-SearchBot) | PASS | ALLOWED (explicit, /api disallowed) |
| `robots.txt` (PerplexityBot) | PASS | ALLOWED (explicit, /api disallowed) |
| `robots.txt` (ClaudeBot) | PASS | ALLOWED (explicit, /api disallowed) |
| `robots.txt` (Google-Extended) | PASS | ALLOWED (explicit, /api disallowed) |
| `/llms.txt` | PASS | HTTP 200 |
| `/sitemap.xml` | PASS | HTTP 200 |
| SSR Text-to-Script Ratio | PASS | Server-rendered HTML prose present |
| JSON-LD (`application/ld+json`) | PASS | Organization, WebSite, Person, SoftwareApplication, Service, ProfessionalService, FAQPage |
| Canonical Tag | PASS | https://aevuratech.in/ |
```

## Full 50-Prompt Citation Audits

Automated technical checks tell you whether crawlers *can* read your site. To measure whether ChatGPT, Perplexity, Claude, and Gemini *actually cite* your product against named competitors across buyer evaluation prompts, see the [Aevura 50-Prompt Citation Audit specification](https://aevuratech.in/deliverables/citation-audit) or explore [Aevura Technologies](https://aevuratech.in).

## License

MIT — see [LICENSE](./LICENSE).
