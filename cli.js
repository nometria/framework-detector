#!/usr/bin/env node
// framework-detector CLI — detect a website's framework and rendering model.
//
//   framework-detector <url>                 detect from a live URL
//   framework-detector <path-to-package.json> detect from a manifest file
//   framework-detector <url|path> --json      machine-readable JSON output

import { readFileSync, existsSync } from "node:fs";
import { detectFromUrl, detectFromManifest } from "./index.js";

function usage() {
  console.log(`framework-detector — detect a website's framework and rendering model (CSR/SSR/SSG).

Usage:
  framework-detector <url>                     Detect from a live URL
  framework-detector <path-to-package.json>    Detect from a package.json / manifest file
  framework-detector <target> --json           Output raw JSON

Examples:
  framework-detector https://example.com
  framework-detector ./package.json
  framework-detector nextjs.org --json`);
}

function isLikelyPath(arg) {
  if (existsSync(arg)) return true;
  if (/^https?:\/\//i.test(arg)) return false;
  return /\.(json|txt|toml)$/i.test(arg) || arg.startsWith("./") || arg.startsWith("/") || arg.startsWith("../");
}

const COLORS = {
  reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m",
  green: "\x1b[32m", yellow: "\x1b[33m", red: "\x1b[31m", cyan: "\x1b[36m",
};
const tty = process.stdout.isTTY;
const c = (color, s) => (tty ? `${COLORS[color]}${s}${COLORS.reset}` : s);

function ratingColor(rating) {
  if (rating === "Good") return "green";
  if (rating === "Poor") return "red";
  return "yellow";
}

function renderPretty(r) {
  if (!r.ok) {
    console.error(c("red", `✖ ${r.error || "Detection failed"}`));
    return;
  }
  const lines = [];
  lines.push(c("bold", `Framework Detector`) + c("dim", `  (${r.mode})`));
  lines.push("");
  if (r.url) lines.push(`  ${c("dim", "URL")}          ${r.url}`);
  if (r.title) lines.push(`  ${c("dim", "Title")}        ${r.title}`);
  if (r.status != null) lines.push(`  ${c("dim", "Status")}       ${r.status}`);
  lines.push(`  ${c("dim", "Framework")}    ${c("cyan", r.framework)}` + (r.confidence ? c("dim", `  (${r.confidence} confidence)`) : ""));
  lines.push(`  ${c("dim", "Rendering")}    ${c("bold", r.rendering)}`);
  if (r.vibePlatform) lines.push(`  ${c("dim", "Generator")}    ${r.vibePlatform}`);
  if (r.packageManager) lines.push(`  ${c("dim", "Pkg manager")}  ${r.packageManager}`);
  if (r.startCmd) lines.push(`  ${c("dim", "Start cmd")}    ${r.startCmd}`);
  if (Array.isArray(r.hosting) && r.hosting.length) lines.push(`  ${c("dim", "Hosting")}      ${r.hosting.join(", ")}`);
  if (Array.isArray(r.cdn) && r.cdn.length) lines.push(`  ${c("dim", "CDN")}          ${r.cdn.join(", ")}`);
  if (r.needsDb != null) lines.push(`  ${c("dim", "Needs DB")}     ${r.needsDb ? "yes" : "no"}`);
  if (r.seoCompatibility) lines.push(`  ${c("dim", "SEO")}          ${c(ratingColor(r.seoCompatibility), r.seoCompatibility)}`);
  if (r.seoCompatibilityNote) lines.push(`               ${c("dim", r.seoCompatibilityNote)}`);

  if (Array.isArray(r.recommendations) && r.recommendations.length) {
    lines.push("");
    lines.push(c("bold", "  Recommendations"));
    for (const rec of r.recommendations) lines.push(`    ${c("yellow", "•")} ${rec}`);
  }

  if (Array.isArray(r.signals) && r.signals.length) {
    const hits = r.signals.filter((s) => s.found);
    if (hits.length) {
      lines.push("");
      lines.push(c("dim", "  Signals matched: ") + hits.map((s) => s.signal).join(", "));
    }
  }

  console.log(lines.join("\n"));
}

async function main() {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const positional = args.filter((a) => a !== "--json" && a !== "-h" && a !== "--help");

  if (args.includes("-h") || args.includes("--help") || positional.length === 0) {
    usage();
    process.exit(positional.length === 0 ? 1 : 0);
  }

  const target = positional[0];
  let result;
  try {
    if (isLikelyPath(target)) {
      if (!existsSync(target)) throw new Error(`File not found: ${target}`);
      const contents = readFileSync(target, "utf8");
      result = detectFromManifest(contents);
    } else {
      result = await detectFromUrl(target);
    }
  } catch (e) {
    if (json) {
      console.log(JSON.stringify({ ok: false, error: String(e.message || e) }, null, 2));
    } else {
      console.error(c("red", `✖ ${String(e.message || e)}`));
    }
    process.exit(1);
  }

  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    renderPretty(result);
  }
  if (!result.ok) process.exit(1);
}

main();
