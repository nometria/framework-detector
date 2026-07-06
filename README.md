# framework-detector

Detect a website's framework and rendering model (**CSR / SSR / SSG**) — plus its host, CDN, and likely database need — from a **live URL** or a **package.json**. A tiny, dependency-free alternative to heavier tech-fingerprinting tools like Wappalyzer.

- Zero dependencies. Pure Node ESM, built-ins only (uses the global `fetch`, Node 18+).
- Two input modes: fetch-and-fingerprint a URL, or statically analyse a `package.json` (or Python manifest).
- Reports framework, rendering model, confidence, host/CDN, SEO verdict, DB-need, and recommendations.

## Install

```bash
npm install framework-detector
```

Or run the CLI without installing:

```bash
npx framework-detector https://example.com
```

## CLI usage

```bash
framework-detector <url>                     # detect from a live URL
framework-detector <path-to-package.json>    # detect from a manifest file
framework-detector <target> --json           # machine-readable JSON output
```

Examples:

```bash
framework-detector https://nextjs.org
framework-detector ./package.json
framework-detector example.com --json
```

## Library usage

```js
import { detect, detectFromUrl, detectFromManifest, detectFromHtml } from "framework-detector";

// From a live URL (fetches the page):
const site = await detectFromUrl("https://example.com");
console.log(site.framework, site.rendering); // e.g. "Next.js" "SSR"

// From a package.json object or string (no network):
const pkg = detectFromManifest({ dependencies: { react: "18", }, devDependencies: { vite: "5" } });
console.log(pkg.framework, pkg.startCmd); // "React (Vite)" "npm run dev"

// From raw HTML + headers you already have (pure, offline):
const html = detectFromHtml("<div id='root'></div>", { server: "Vercel" });

// One-call dispatcher — accepts a URL, a package.json (object/string), or { mode, url, manifest }:
const auto = await detect("https://example.com");
```

## Sample output

```json
{
  "ok": true,
  "mode": "url",
  "url": "https://example.com/",
  "status": 200,
  "title": "Example",
  "framework": "Next.js",
  "confidence": "high",
  "rendering": "SSR",
  "vibePlatform": null,
  "hosting": ["Vercel"],
  "cdn": ["Cloudflare"],
  "needsDb": true,
  "seoCompatibility": "Good",
  "seoCompatibilityNote": "Server-rendered HTML — content is present in the initial response and crawlable by search engines.",
  "recommendations": ["..."],
  "signals": [{ "signal": "Next.js", "found": true }]
}
```

## What it detects

- **Frameworks:** Next.js, Nuxt, Gatsby, Astro, SvelteKit, Svelte, Angular, Vue, Vite, React, WordPress, Shopify — and Django, FastAPI, Flask from Python manifests.
- **Rendering model:** SSR, SSG, or CSR (refined with an empty-shell content heuristic on live pages).
- **Generators:** Base44, Lovable, Bolt, v0, Manus ("vibe-coded" markers).
- **Hosting / CDN:** Vercel, Netlify, Cloudflare, AWS, GitHub Pages, Fastly, Nginx, Apache, CloudFront, Akamai.
- **Package manager & start command** from `package.json` scripts and the `packageManager` field.

## Toolkit

Part of a small toolkit of standalone, dependency-free web-analysis utilities. Each does one thing well and composes cleanly in Node ESM.

## License

MIT
