// Offline tests — no network. Exercises package.json detection and HTML
// fingerprinting against fixed strings. Run with: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { detectFromManifest, detectFromHtml, detect } from "./index.js";

// ── package.json detection ──────────────────────────────────────────────────

test("detects Next.js from a package.json string", () => {
  const r = detectFromManifest(JSON.stringify({
    name: "app", dependencies: { next: "14.0.0", react: "18.2.0" }, scripts: { start: "next start" },
  }));
  assert.equal(r.ok, true);
  assert.equal(r.framework, "Next.js");
  assert.equal(r.rendering, "SSR");
  assert.equal(r.startCmd, "npm run start");
  assert.equal(r.mode, "package");
});

test("detects React (Vite) from a package.json object", () => {
  const r = detectFromManifest({
    name: "spa", dependencies: { react: "18.2.0" }, devDependencies: { vite: "5.0.0" }, scripts: { dev: "vite" },
  });
  assert.equal(r.framework, "React (Vite)");
  assert.equal(r.rendering, "CSR");
  assert.equal(r.startCmd, "npm run dev");
});

test("detects a database dependency", () => {
  const r = detectFromManifest({ dependencies: { next: "14", "@prisma/client": "5" } });
  assert.equal(r.needsDb, true);
});

test("honours the packageManager field", () => {
  const r = detectFromManifest({ packageManager: "pnpm@9.0.0", dependencies: { vite: "5" }, scripts: { dev: "vite" } });
  assert.equal(r.packageManager, "pnpm");
  assert.equal(r.startCmd, "pnpm run dev");
});

test("detects Astro as SSG", () => {
  const r = detectFromManifest({ dependencies: { astro: "4.0.0" } });
  assert.equal(r.framework, "Astro");
  assert.equal(r.rendering, "SSG");
});

test("detects a Python manifest (Django) as needing a DB", () => {
  const r = detectFromManifest("Django==5.0\npsycopg2-binary==2.9\n");
  assert.equal(r.framework, "Django");
  assert.equal(r.rendering, "SSR");
  assert.equal(r.needsDb, true);
  assert.equal(r.packageManager, "pip");
  assert.equal(r.startCmd, "python manage.py runserver 0.0.0.0:8000");
});

test("detects FastAPI from a manifest", () => {
  const r = detectFromManifest("fastapi\nuvicorn\n");
  assert.equal(r.framework, "FastAPI");
  assert.match(r.startCmd, /uvicorn/);
});

test("throws on an unrecognised package.json", () => {
  assert.throws(() => detectFromManifest({ name: "nothing", dependencies: { lodash: "4" } }), /No known framework/);
});

test("throws on invalid JSON", () => {
  assert.throws(() => detectFromManifest("{ not json"), /valid JSON|recognise/);
});

// ── HTML fingerprinting ─────────────────────────────────────────────────────

test("fingerprints Next.js from HTML markers", () => {
  const paragraph = "Hello world, this is real server-rendered content that appears directly in the initial HTML response. ".repeat(4);
  const html = `<!doctype html><html><body><div id="__next"><h1>${paragraph}</h1></div><script src="/_next/static/chunks/main.js"></script></body></html>`;
  const r = detectFromHtml(html, { server: "Vercel" });
  assert.equal(r.framework, "Next.js");
  assert.equal(r.rendering, "SSR");
  assert.deepEqual(r.hosting, ["Vercel"]);
});

test("detects a client-rendered empty React shell as CSR", () => {
  const html = `<!doctype html><html><head><title>My SPA</title></head><body><div id="root"></div><script src="/assets/index-abc123.js"></script><script>window.ReactDOM=1</script></body></html>`;
  const r = detectFromHtml(html, { "x-powered-by": "Express" });
  assert.equal(r.rendering, "CSR");
  assert.equal(r.title, "My SPA");
  assert.equal(r.seoCompatibility, "Poor");
});

test("detects Gatsby as SSG", () => {
  const html = `<div id="___gatsby">Rendered content that is long enough to look like a real server rendered page body here so we do not trip the client shell heuristic and it stays classified as static site generation output</div><link href="/page-data/index/page-data.json">`;
  const r = detectFromHtml(html);
  assert.equal(r.framework, "Gatsby");
  assert.equal(r.rendering, "SSG");
  assert.equal(r.seoCompatibility, "Good");
});

test("detects the Base44 generator marker", () => {
  const html = `<html><body class="b44-app"><div id="root"></div><script src="https://base44.app/bundle.js"></script></body></html>`;
  const r = detectFromHtml(html);
  assert.equal(r.vibePlatform, "Base44");
});

test("detects Cloudflare CDN from headers", () => {
  const html = `<html><body><div id="root"></div></body></html>`;
  const r = detectFromHtml(html, { "cf-ray": "abc", server: "cloudflare" });
  assert.deepEqual(r.cdn, ["Cloudflare"]);
  assert.deepEqual(r.hosting, ["Cloudflare"]);
});

test("unknown HTML falls back gracefully", () => {
  const r = detectFromHtml("<html><body><p>plain</p></body></html>");
  assert.equal(r.framework, "Unknown");
  assert.equal(r.confidence, "low");
});

// ── dispatcher ──────────────────────────────────────────────────────────────

test("detect() routes a package.json object to manifest detection", async () => {
  const r = await detect({ dependencies: { vue: "3.4.0" } });
  assert.equal(r.framework, "Vue");
  assert.equal(r.mode, "package");
});

test("detect() routes a JSON string to manifest detection", async () => {
  const r = await detect(JSON.stringify({ dependencies: { gatsby: "5" } }));
  assert.equal(r.framework, "Gatsby");
});
