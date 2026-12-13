#!/usr/bin/env node
/**
 * ai-search-readiness-check (check.mjs)
 * Zero-dependency CLI to inspect a domain's technical AI-search (GEO) readiness:
 *  1. robots.txt crawler rules (GPTBot, OAI-SearchBot, PerplexityBot, ClaudeBot, Google-Extended)
 *  2. /llms.txt and /sitemap.xml presence
 *  3. SSR HTML visible text-to-script ratio (CSR vs SSR detection)
 *  4. application/ld+json schema blocks & canonical link tag
 *
 * Usage: node check.mjs <domain-or-url>
 * MIT License — Aevura Technologies (https://aevuratech.in)
 */

const TARGET_BOTS = [
  'GPTBot',
  'OAI-SearchBot',
  'PerplexityBot',
  'ClaudeBot',
  'Google-Extended',
];

function normalizeOrigin(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  const candidate = trimmed.startsWith('http://') || trimmed.startsWith('https://')
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

async function fetchText(url, accept = '*/*') {
  const start = Date.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
      headers: {
        'User-Agent': 'Aevura-GEO-Readiness-Check/1.0 (+https://aevuratech.in)',
        Accept: accept,
      },
    });
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      text,
      url: res.url,
      elapsedMs: Date.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      text: '',
      url,
      elapsedMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function parseRobotsTxt(rawText) {
  const lines = rawText.split(/\r?\n/);
  const groups = new Map();
  let currentAgents = [];
  let sawRuleInGroup = false;

  for (const rawLine of lines) {
    const hashIdx = rawLine.indexOf('#');
    const clean = (hashIdx >= 0 ? rawLine.slice(0, hashIdx) : rawLine).trim();
    if (!clean) continue;

    const colonIdx = clean.indexOf(':');
    if (colonIdx === -1) continue;

    const directive = clean.slice(0, colonIdx).trim().toLowerCase();
    const value = clean.slice(colonIdx + 1).trim();

    if (directive === 'user-agent') {
      if (sawRuleInGroup) {
        currentAgents = [];
        sawRuleInGroup = false;
      }
      const agent = value.toLowerCase();
      if (!groups.has(agent)) groups.set(agent, { allow: [], disallow: [] });
      currentAgents.push(agent);
    } else if ((directive === 'allow' || directive === 'disallow') && currentAgents.length > 0) {
      sawRuleInGroup = true;
      for (const agent of currentAgents) {
        groups.get(agent)[directive].push(value);
      }
    }
  }

  function evaluateBot(botName) {
    const key = botName.toLowerCase();
    const specific = groups.get(key);
    const wildcard = groups.get('*');
    const group = specific || wildcard;
    const inherited = !specific && Boolean(wildcard);

    if (!group) {
      return { status: 'ALLOWED (no robots.txt rules)', allowed: true, blocksApi: false, explicit: false };
    }

    const blocksRoot = group.disallow.some((p) => p === '/');
    const allowsRoot = group.allow.some((p) => p === '/');
    const blocksApi = group.disallow.some((p) => p.startsWith('/api'));

    if (blocksRoot && !allowsRoot) {
      return {
        status: inherited ? 'BLOCKED (via *)' : 'BLOCKED (explicit)',
        allowed: false,
        blocksApi,
        explicit: !inherited,
      };
    }

    return {
      status: inherited
        ? `ALLOWED (via *${blocksApi ? ', /api disallowed' : ''})`
        : `ALLOWED (explicit${blocksApi ? ', /api disallowed' : ''})`,
      allowed: true,
      blocksApi,
      explicit: !inherited,
    };
  }

  const results = {};
  for (const bot of TARGET_BOTS) {
    results[bot] = evaluateBot(bot);
  }
  return results;
}

function extractTagBodies(html, openPrefix, closeTag) {
  const bodies = [];
  const lower = html.toLowerCase();
  const closeLower = closeTag.toLowerCase();
  let cursor = 0;

  while (cursor < lower.length) {
    const start = lower.indexOf(openPrefix.toLowerCase(), cursor);
    if (start === -1) break;
    const tagEnd = lower.indexOf('>', start);
    if (tagEnd === -1) break;
    const closeIdx = lower.indexOf(closeLower, tagEnd + 1);
    if (closeIdx === -1) break;
    bodies.push({
      attrs: html.slice(start, tagEnd + 1),
      body: html.slice(tagEnd + 1, closeIdx),
      fullLen: closeIdx + closeLower.length - start,
    });
    cursor = closeIdx + closeLower.length;
  }
  return bodies;
}

function stripTagsSimple(html) {
  let out = '';
  let inTag = false;
  for (let i = 0; i < html.length; i++) {
    const ch = html[i];
    if (ch === '<') {
      inTag = true;
      out += ' ';
    } else if (ch === '>') {
      inTag = false;
    } else if (!inTag) {
      out += ch;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function analyzeHtml(html) {
  const scriptBlocks = extractTagBodies(html, '<script', '</script>');
  const styleBlocks = extractTagBodies(html, '<style', '</style>');

  let scriptBytes = 0;
  const jsonLdTypes = new Set();
  let jsonLdBlockCount = 0;

  for (const block of scriptBlocks) {
    const attrsLower = block.attrs.toLowerCase();
    if (attrsLower.includes('application/ld+json')) {
      jsonLdBlockCount++;
      try {
        const parsed = JSON.parse(block.body.trim());
        const nodes = [];
        const collect = (node) => {
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) {
            node.forEach(collect);
            return;
          }
          if (node['@type']) {
            const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
            types.forEach((t) => jsonLdTypes.add(String(t)));
          }
          if (Array.isArray(node['@graph'])) {
            node['@graph'].forEach(collect);
          }
        };
        collect(parsed);
        void nodes;
      } catch {
        // Invalid JSON-LD block
      }
    } else {
      scriptBytes += block.fullLen;
    }
  }

  let stripped = html;
  for (const block of [...scriptBlocks, ...styleBlocks]) {
    const idx = stripped.indexOf(block.attrs + block.body);
    if (idx !== -1) {
      stripped = stripped.slice(0, idx) + ' ' + stripped.slice(idx + block.fullLen);
    }
  }

  const visibleText = stripTagsSimple(stripped);
  const textChars = visibleText.length;
  const ratio = scriptBytes > 0 ? textChars / scriptBytes : textChars > 0 ? 10 : 0;

  const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]*>/i);
  let canonicalHref = null;
  if (canonicalMatch) {
    const hrefMatch = canonicalMatch[0].match(/href=["']([^"']+)["']/i);
    if (hrefMatch) canonicalHref = hrefMatch[1];
  }

  return {
    htmlBytes: html.length,
    textChars,
    scriptBytes,
    ratio,
    jsonLdBlockCount,
    jsonLdTypes: Array.from(jsonLdTypes),
    canonicalHref,
  };
}

function computeScore(robotsRes, llmsRes, sitemapRes, htmlMetrics) {
  let score = 0;

  // 1. AI Crawler Access (up to 30 pts)
  const allowedCount = TARGET_BOTS.filter((b) => robotsRes[b]?.allowed).length;
  const explicitCount = TARGET_BOTS.filter((b) => robotsRes[b]?.explicit && robotsRes[b]?.allowed).length;
  score += Math.round((allowedCount / TARGET_BOTS.length) * 20);
  score += Math.round((explicitCount / TARGET_BOTS.length) * 10);

  // 2. /llms.txt & /sitemap.xml (up to 20 pts)
  if (llmsRes.ok && llmsRes.text.trim().length > 40) score += 12;
  if (sitemapRes.ok && sitemapRes.text.includes('<url')) score += 8;

  // 3. SSR Text-to-Script Ratio (up to 25 pts)
  if (htmlMetrics.textChars >= 1200) score += 10;
  else if (htmlMetrics.textChars >= 400) score += 5;

  if (htmlMetrics.ratio >= 0.4) score += 15;
  else if (htmlMetrics.ratio >= 0.15) score += 10;
  else if (htmlMetrics.ratio >= 0.05) score += 5;

  // 4. JSON-LD Schema + Canonical (up to 25 pts)
  const typesLower = htmlMetrics.jsonLdTypes.map((t) => t.toLowerCase());
  if (htmlMetrics.jsonLdBlockCount > 0) score += 5;
  if (typesLower.includes('organization')) score += 5;
  if (typesLower.includes('website')) score += 4;
  if (typesLower.includes('service') || typesLower.includes('professionalservice') || typesLower.includes('softwareapplication')) score += 4;
  if (typesLower.includes('person') || typesLower.includes('faqpage')) score += 4;
  if (htmlMetrics.canonicalHref) score += 3;

  return Math.min(100, score);
}

async function main() {
  const input = process.argv[2];
  const origin = normalizeOrigin(input);
  if (!origin) {
    console.error('Usage: node check.mjs <domain-or-url> (e.g., node check.mjs aevuratech.in)');
    process.exit(1);
  }

  const [homeRes, robotsTxtRes, llmsTxtRes, sitemapRes] = await Promise.all([
    fetchText(`${origin}/`, 'text/html,application/xhtml+xml'),
    fetchText(`${origin}/robots.txt`, 'text/plain'),
    fetchText(`${origin}/llms.txt`, 'text/plain'),
    fetchText(`${origin}/sitemap.xml`, 'application/xml,text/xml'),
  ]);

  const robotsEval = robotsTxtRes.ok
    ? parseRobotsTxt(robotsTxtRes.text)
    : Object.fromEntries(TARGET_BOTS.map((b) => [b, { status: `robots.txt HTTP ${robotsTxtRes.status}`, allowed: true, blocksApi: false, explicit: false }]));

  const htmlMetrics = homeRes.ok
    ? analyzeHtml(homeRes.text)
    : { htmlBytes: 0, textChars: 0, scriptBytes: 0, ratio: 0, jsonLdBlockCount: 0, jsonLdTypes: [], canonicalHref: null };

  const totalScore = computeScore(robotsEval, llmsTxtRes, sitemapRes, htmlMetrics);
  const sitemapUrls = sitemapRes.ok ? (sitemapRes.text.match(/<loc>/g) || []).length : 0;
  const llmsLines = llmsTxtRes.ok ? llmsTxtRes.text.trim().split(/\r?\n/).length : 0;

  console.log(`\n# AI Search (GEO) Readiness Scorecard — ${origin}`);
  console.log(`**Overall Readiness Score:** **${totalScore}/100** | **Homepage HTTP:** ${homeRes.status} (${homeRes.elapsedMs}ms)\n`);
  console.log(`| Signal | Observed Status | Details |`);
  console.log(`|---|---|---|`);

  for (const bot of TARGET_BOTS) {
    console.log(`| \`robots.txt\` (${bot}) | ${robotsEval[bot].allowed ? 'PASS' : 'BLOCKED'} | ${robotsEval[bot].status} |`);
  }

  console.log(`| \`/llms.txt\` | ${llmsTxtRes.ok ? 'PASS' : 'MISSING'} | HTTP ${llmsTxtRes.status}${llmsTxtRes.ok ? ` (${llmsLines} lines)` : ''} |`);
  console.log(`| \`/sitemap.xml\` | ${sitemapRes.ok ? 'PASS' : 'MISSING'} | HTTP ${sitemapRes.status}${sitemapRes.ok ? ` (${sitemapUrls} URLs)` : ''} |`);
  console.log(`| SSR Text-to-Script Ratio | ${htmlMetrics.ratio >= 0.15 ? 'PASS' : 'LOW (CSR-Heavy)'} | ${htmlMetrics.ratio.toFixed(2)}x (${htmlMetrics.textChars} text chars vs ${htmlMetrics.scriptBytes} script chars) |`);
  console.log(`| JSON-LD (\`application/ld+json\`) | ${htmlMetrics.jsonLdTypes.length > 0 ? 'PASS' : 'MISSING'} | ${htmlMetrics.jsonLdBlockCount} block(s): ${htmlMetrics.jsonLdTypes.length > 0 ? htmlMetrics.jsonLdTypes.join(', ') : 'None'} |`);
  console.log(`| Canonical Tag | ${htmlMetrics.canonicalHref ? 'PASS' : 'MISSING'} | ${htmlMetrics.canonicalHref || 'No <link rel="canonical"> detected'} |\n`);
}

main();
