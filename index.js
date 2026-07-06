// framework-detector — detect a website's framework and rendering model
// (CSR/SSR/SSG) plus host/CDN from a live URL, or the framework and start
// command from a package.json / Python manifest.
//
// Zero dependencies. Pure Node ESM, built-ins only (global fetch, Node 18+).

const TIMEOUT_MS = 12000;

// ── URL fingerprinting ────────────────────────────────────────────────────────

// Ordered most-specific → least. Each returns true when its marker set matches.
const FRAMEWORK_SIGNATURES = [
  ["Next.js", (h, s) => /__next|\/_next\//.test(h) || /next\.js/.test(s), "SSR"],
  ["Nuxt", (h) => /__nuxt|\/_nuxt\//.test(h), "SSR"],
  ["Gatsby", (h) => /___gatsby|\/page-data\/|gatsby-/.test(h), "SSG"],
  ["Astro", (h) => /astro-island|astro-/.test(h), "SSG"],
  ["SvelteKit", (h) => /\/_app\/immutable\/|sveltekit/.test(h), "SSR"],
  ["Svelte", (h) => /svelte-[0-9a-z]{4,}/.test(h), "CSR"],
  ["Angular", (h) => /ng-version|\/main\.[0-9a-f]+\.js|angular/.test(h), "CSR"],
  ["Vue", (h) => /vue(\.|@|\.js)|data-v-[0-9a-f]/.test(h), "CSR"],
  ["Vite", (h) => /\/assets\/index-[0-9a-z]+\.js|type="module".{0,80}\/assets\//.test(h), "CSR"],
  ["React", (h) => /data-reactroot|react-dom|_reactListening|\bReactDOM\b/.test(h), "CSR"],
  ["WordPress", (h) => /wp-content|wp-includes/.test(h), "SSR"],
  ["Shopify", (h, s) => /cdn\.shopify|shopify/.test(h) || /shopify/.test(s), "SSR"],
];

// "Vibe-coded" generator markers.
const VIBE_SIGNATURES = [
  ["Base44", (h) => /base44|b44-/.test(h)],
  ["Lovable", (h) => /lovable\.(dev|app)|gpt-engineer/.test(h)],
  ["Bolt", (h) => /bolt\.new|stackblitz/.test(h)],
  ["v0", (h) => /v0\.dev|vercel\/v0/.test(h)],
  ["Manus", (h) => /manus\./.test(h)],
];

const HOSTING_FROM_HEADERS = [
  ["Vercel", (s) => /vercel/.test(s)],
  ["Netlify", (s) => /netlify/.test(s)],
  ["Cloudflare", (s) => /cloudflare/.test(s)],
  ["AWS", (s) => /amazons3|cloudfront|aws|x-amz/.test(s)],
  ["GitHub Pages", (s) => /github\.com|github pages/.test(s)],
  ["Fastly", (s) => /fastly/.test(s)],
  ["Nginx", (s) => /nginx/.test(s)],
  ["Apache", (s) => /apache/.test(s)],
];

const CDN_FROM_HEADERS = [
  ["Cloudflare", (s) => /cloudflare|cf-ray/.test(s)],
  ["Fastly", (s) => /fastly/.test(s)],
  ["CloudFront", (s) => /cloudfront/.test(s)],
  ["Akamai", (s) => /akamai/.test(s)],
];

function normalizeUrl(url) {
  url = (url || "").trim();
  if (!/^https?:\/\//.test(url)) url = "https://" + url;
  return url;
}

// Very rough "does the body contain real content, or is it an empty JS shell?".
function looksClientRendered(html) {
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : html;
  const withoutScripts = body.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, "").trim();
  const rootOnly = /<div[^>]+id=["'](root|app|__next|__nuxt)["'][^>]*>\s*<\/div>/i.test(body);
  return withoutScripts.length < 240 || rootOnly;
}

function seoVerdict(rendering) {
  if (rendering === "SSR" || rendering === "SSG") {
    return { rating: "Good", note: "Server-rendered HTML — content is present in the initial response and crawlable by search engines." };
  }
  if (rendering === "CSR") {
    return { rating: "Poor", note: "Client-rendered shell — content is injected by JavaScript, which many crawlers won't execute. Consider SSR/SSG or prerendering." };
  }
  return { rating: "Fair", note: "Rendering model unclear — verify that key content appears in the raw HTML response." };
}

// Core: fingerprint framework, rendering, host/CDN, etc. from raw HTML + headers.
// Pure and offline — no network. Exposed so callers (and tests) can fingerprint
// HTML they already have.
export function detectFromHtml(html, headers = {}, meta = {}) {
  html = html || "";
  const h = html.toLowerCase();
  const normHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) normHeaders[String(k).toLowerCase()] = v;
  const headerStr = Object.entries(normHeaders).map(([k, v]) => `${k}: ${v}`).join(" ").toLowerCase();
  const serverStr = `${normHeaders["server"] || ""} ${normHeaders["x-powered-by"] || ""} ${normHeaders["via"] || ""} ${headerStr}`.toLowerCase();

  // Framework: first matching signature wins (ordered specific → generic).
  let framework = "Unknown", baseRendering = null, matchCount = 0;
  const signals = [];
  for (const [name, test, defaultRender] of FRAMEWORK_SIGNATURES) {
    const found = test(h, serverStr);
    if (found) {
      matchCount++;
      if (framework === "Unknown") { framework = name; baseRendering = defaultRender; }
    }
    signals.push({ signal: name, found });
  }

  // Rendering: refine the framework's default with a content heuristic.
  let rendering = baseRendering || "Unknown";
  const clientShell = looksClientRendered(html);
  if (baseRendering === "SSR" && clientShell) rendering = "CSR";
  else if (framework === "Unknown") rendering = clientShell ? "CSR" : "SSR";
  signals.push({ signal: "Client-rendered shell (empty <body>)", found: clientShell });

  // Vibe-coded generator.
  let vibePlatform = null;
  for (const [name, test] of VIBE_SIGNATURES) {
    const found = test(h);
    if (found && !vibePlatform) vibePlatform = name;
    signals.push({ signal: `Generator: ${name}`, found });
  }

  const hosting = HOSTING_FROM_HEADERS.filter(([, t]) => t(serverStr)).map(([n]) => n);
  const cdn = CDN_FROM_HEADERS.filter(([, t]) => t(serverStr)).map(([n]) => n);

  // DB-need heuristic: SSR frameworks + auth/api hints usually mean a backend/DB.
  const dbHints = /supabase|firebase|\/api\/|graphql|prisma|mongodb|postgres/.test(h);
  const needsDb = rendering === "SSR" || dbHints;

  const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  const title = titleMatch ? titleMatch[1].trim().slice(0, 200) : null;

  const confidence = matchCount >= 2 ? "high" : matchCount === 1 ? "medium" : "low";
  const seo = seoVerdict(rendering);

  const recommendations = [];
  if (rendering === "CSR") recommendations.push("Client-rendered: add SSR/SSG or a prerender layer so crawlers see content.");
  if (!normHeaders["content-security-policy"]) recommendations.push("No Content-Security-Policy header — add one to mitigate XSS.");
  if (framework === "Vite" || (framework === "React" && rendering === "CSR")) recommendations.push("SPA detected: confirm SPA rewrite/fallback rules and meta tags for social/SEO.");
  if (needsDb) recommendations.push("Backend/DB signals present: verify env keys aren't exposed and access is authenticated.");
  if (!recommendations.length) recommendations.push("Solid baseline — content appears crawlable and no obvious SEO blockers.");

  return {
    ok: true,
    mode: "url",
    url: meta.url || null,
    status: meta.status ?? null,
    durationMs: meta.durationMs ?? null,
    title,
    framework,
    confidence,
    rendering,
    vibePlatform,
    signals,
    hosting,
    cdn,
    needsDb,
    seoCompatibility: seo.rating,
    seoCompatibilityNote: seo.note,
    recommendations,
  };
}

// Fetch a URL and fingerprint it. All functionality is exposed (no gating).
export async function detectFromUrl(rawUrl) {
  const url = normalizeUrl(rawUrl);
  if (!url || !/\.[a-z]{2,}/i.test(url)) throw new Error("Provide a valid URL");

  const t0 = Date.now();
  let res, html = "", headers = {}, status = 0, finalUrl = url;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    res = await fetch(url, { redirect: "follow", signal: ctrl.signal, headers: { "User-Agent": "FrameworkDetector/1.0" } });
    clearTimeout(timer);
    status = res.status;
    finalUrl = res.url || url;
    res.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
    html = await res.text();
  } catch (e) {
    return { ok: false, mode: "url", url, error: `Could not fetch URL (${String(e.message || e)})`, durationMs: Date.now() - t0 };
  }

  return detectFromHtml(html, headers, { url: finalUrl, status, durationMs: Date.now() - t0 });
}

// ── package.json / manifest detection ──────────────────────────────────────────

function hasDep(pkg, name) {
  for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    const deps = pkg[section];
    if (deps && typeof deps === "object" && name in deps) return true;
  }
  return false;
}

// Detect the stack from a package.json (object or string) or a Python manifest
// string (requirements.txt / pyproject.toml / manage.py paste). All signals exposed.
export function detectFromManifest(input) {
  const t0 = Date.now();
  let text;
  if (input && typeof input === "object") {
    text = JSON.stringify(input);
  } else {
    text = (input || "").trim();
  }
  if (!text) throw new Error("Provide the contents of a package.json (or a Python manifest)");

  const lower = text.toLowerCase();
  const looksJson = text.startsWith("{");

  // Python manifest path — requirements.txt / pyproject / manage.py-style paste.
  if (!looksJson) {
    let framework = "Unknown", rendering = "SSR", needsDb = false;
    const signals = [];
    const py = [
      ["FastAPI", /\bfastapi\b/, false],
      ["Django", /\bdjango\b/, true],
      ["Flask", /\bflask\b/, false],
    ];
    for (const [name, re, db] of py) {
      const found = re.test(lower);
      signals.push({ signal: `Python: ${name}`, found });
      if (found && framework === "Unknown") { framework = name; needsDb = db; }
    }
    if (/\b(psycopg2|sqlalchemy|asyncpg|django|databases|supabase)\b/.test(lower)) needsDb = true;
    if (framework === "Unknown") {
      throw new Error("Couldn't recognise this manifest. Provide a package.json, requirements.txt or pyproject.toml.");
    }
    const seo = { rating: "Good", note: "Server-side Python app — responses are server-rendered and crawlable." };
    const recommendations = [
      "Ensure production server (uvicorn/gunicorn) binds 0.0.0.0 and a health path.",
      needsDb ? "Database dependency present — provision it and keep credentials in env." : "No obvious database dependency detected.",
    ];
    return {
      ok: true, mode: "package", durationMs: Date.now() - t0,
      framework, confidence: "high", rendering, vibePlatform: null,
      packageManager: "pip",
      startCmd: framework === "Django" ? "python manage.py runserver 0.0.0.0:8000" : framework === "FastAPI" ? "uvicorn app.main:app --host 0.0.0.0 --port 8000" : "flask run --host 0.0.0.0",
      signals,
      hosting: null, cdn: null,
      needsDb,
      seoCompatibility: seo.rating,
      seoCompatibilityNote: seo.note,
      recommendations,
    };
  }

  let pkg;
  if (input && typeof input === "object" && !Array.isArray(input)) {
    pkg = input;
  } else {
    try {
      pkg = JSON.parse(text);
    } catch {
      throw new Error("That isn't valid JSON. Provide a complete package.json.");
    }
  }
  if (!pkg || typeof pkg !== "object") throw new Error("Provide a complete package.json object.");

  const scripts = (pkg.scripts && typeof pkg.scripts === "object") ? pkg.scripts : {};
  const isNext = hasDep(pkg, "next");
  const isNuxt = hasDep(pkg, "nuxt") || hasDep(pkg, "nuxt3");
  const isGatsby = hasDep(pkg, "gatsby");
  const isAstro = hasDep(pkg, "astro");
  const isSvelteKit = hasDep(pkg, "@sveltejs/kit");
  const isSvelte = hasDep(pkg, "svelte");
  const isVue = hasDep(pkg, "vue");
  const isVite = hasDep(pkg, "vite");
  const isReact = hasDep(pkg, "react");

  let framework = "Unknown", rendering = "Unknown";
  if (isNext) { framework = "Next.js"; rendering = "SSR"; }
  else if (isNuxt) { framework = "Nuxt"; rendering = "SSR"; }
  else if (isGatsby) { framework = "Gatsby"; rendering = "SSG"; }
  else if (isAstro) { framework = "Astro"; rendering = "SSG"; }
  else if (isSvelteKit) { framework = "SvelteKit"; rendering = "SSR"; }
  else if (isSvelte) { framework = "Svelte"; rendering = "CSR"; }
  else if (isVue) { framework = "Vue"; rendering = "CSR"; }
  else if (isReact && isVite) { framework = "React (Vite)"; rendering = "CSR"; }
  else if (isVite) { framework = "Vite"; rendering = "CSR"; }
  else if (isReact) { framework = "React"; rendering = "CSR"; }
  else if (scripts.start || scripts.serve) { framework = "Node server"; rendering = "SSR"; }

  const signals = [
    { signal: "next", found: isNext },
    { signal: "nuxt", found: isNuxt },
    { signal: "gatsby", found: isGatsby },
    { signal: "astro", found: isAstro },
    { signal: "@sveltejs/kit", found: isSvelteKit },
    { signal: "svelte", found: isSvelte },
    { signal: "vue", found: isVue },
    { signal: "vite", found: isVite },
    { signal: "react", found: isReact },
    { signal: "scripts.dev", found: Boolean(scripts.dev) },
    { signal: "scripts.build", found: Boolean(scripts.build) },
    { signal: "scripts.start", found: Boolean(scripts.start) },
  ];

  const packageManager = pkg.packageManager
    ? String(pkg.packageManager).split("@")[0]
    : (hasDep(pkg, "pnpm") ? "pnpm" : "npm");

  const needsDb = ["@supabase/supabase-js", "firebase", "@prisma/client", "prisma", "mongoose", "pg", "mysql2", "drizzle-orm"].some((d) => hasDep(pkg, d));

  let startCmd = null;
  if (isNext) startCmd = `${packageManager} run ${scripts.start ? "start" : "dev"}`;
  else if (isVite || isReact) startCmd = `${packageManager} run ${scripts.dev ? "dev" : "start"}`;
  else if (scripts.start) startCmd = `${packageManager} run start`;

  if (framework === "Unknown") {
    throw new Error("No known framework found in that package.json (no next/nuxt/astro/svelte/vue/vite/react dependency and no start script).");
  }

  const confidence = "high";
  const seo = seoVerdict(rendering);
  const recommendations = [];
  if (rendering === "CSR") recommendations.push("Client-rendered: add SSR/SSG or prerendering for SEO and social previews.");
  if (isVite && !isNext) recommendations.push("Vite SPA: ensure SPA rewrite/fallback rules on the host.");
  if (needsDb) recommendations.push("Database dependency detected — provision it and keep credentials out of the client bundle.");
  if (!recommendations.length) recommendations.push("Framework is server-capable — content should be crawlable when deployed with SSR/SSG on.");

  return {
    ok: true,
    mode: "package",
    durationMs: Date.now() - t0,
    framework,
    confidence,
    rendering,
    vibePlatform: null,
    packageManager,
    startCmd,
    signals,
    hosting: null,
    cdn: null,
    needsDb,
    seoCompatibility: seo.rating,
    seoCompatibilityNote: seo.note,
    recommendations,
  };
}

// Convenience dispatcher. Pass a URL string, a package.json object/string, or an
// options object { mode, url, manifest }.
export async function detect(input, opts = {}) {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    // Could be an options bag or a package.json object.
    if (input.mode === "package" || typeof input.manifest === "string" || input.packageJson) {
      return detectFromManifest(input.manifest || input.packageJson);
    }
    if (input.mode === "url" && typeof input.url === "string") {
      return detectFromUrl(input.url);
    }
    if (input.dependencies || input.devDependencies || input.scripts || input.name) {
      return detectFromManifest(input);
    }
  }
  if (opts.mode === "package") return detectFromManifest(input);
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed.startsWith("{") || /\b(fastapi|django|flask)\b/i.test(trimmed) || /==|>=/.test(trimmed)) {
      return detectFromManifest(trimmed);
    }
    return detectFromUrl(trimmed);
  }
  throw new Error("Provide a URL string, a package.json (object or string), or { mode, url, manifest }.");
}

export default detect;
