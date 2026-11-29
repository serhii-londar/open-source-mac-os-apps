#!/usr/bin/env node
/**
 * Generates small WebP card thumbnails for the GitHub Pages site.
 *
 * For every app in applications.json, the first screenshot that can be shown
 * in an <img> is downloaded, resized to at most 640px wide (first frame only
 * for animated GIF/WebP) and saved as thumbs/<key>.webp, where <key> is
 * cyrb53(screenshot URL) in base 36. assets/app.js computes the same key, and
 * thumbs/manifest.json lists the keys that exist, so the site only requests
 * thumbnails that were generated and falls back to the original URL otherwise.
 *
 * Existing thumbnails are kept; thumbnails no longer referenced are deleted.
 * Requires `sharp` (installed by the workflow with `npm install --no-save`).
 *
 * Usage:
 *   node .github/generate-thumbnails.mjs [--limit N] [--out DIR] [--concurrency N]
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();
const APPS_PATH = path.join(ROOT, "applications.json");

const args = parseArgs(process.argv.slice(2));
const OUT_DIR = path.resolve(ROOT, args.out || "thumbs");
const MANIFEST_PATH = path.join(OUT_DIR, "manifest.json");
const LIMIT = args.limit ? Number(args.limit) : Infinity;
const CONCURRENCY = args.concurrency ? Number(args.concurrency) : 8;

const THUMB_WIDTH = 640;
const THUMB_MAX_HEIGHT = 1000;
const WEBP_QUALITY = 70;
const MAX_DOWNLOAD_BYTES = 30 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 20000;
const VIDEO_EXT_RE = /\.(mov|mp4|m4v|webm|avi|mkv)$/i;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) out[argv[i].slice(2)] = argv[i + 1];
  }
  return out;
}

// Must stay identical to cyrb53() in assets/app.js
function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function renderableScreenshot(url) {
  if (!url || typeof url !== "string") return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (VIDEO_EXT_RE.test(parsed.pathname)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function collectScreenshots() {
  const rawText = fs.readFileSync(APPS_PATH, "utf8").replace(/,(\s*[\]}])/g, "$1");
  const apps = JSON.parse(rawText).applications || [];
  const byKey = new Map();
  for (const app of apps) {
    // Hash the URL exactly as written in applications.json, like assets/app.js does
    const first = (app.screenshots || []).find((url) => renderableScreenshot(url));
    if (first) byKey.set(cyrb53(first), renderableScreenshot(first));
  }
  return byKey;
}

async function download(url) {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    headers: { "User-Agent": "Mozilla/5.0 (compatible; thumbnail-generator/1.0)", Accept: "image/*" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const declared = Number(res.headers.get("content-length") || 0);
  if (declared > MAX_DOWNLOAD_BYTES) throw new Error(`too large (${declared} bytes)`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_DOWNLOAD_BYTES) throw new Error(`too large (${buffer.length} bytes)`);
  return buffer;
}

async function makeThumbnail(key, url) {
  const target = path.join(OUT_DIR, `${key}.webp`);
  const input = await download(url);
  const output = await sharp(input, { animated: false, limitInputPixels: 100_000_000, failOn: "none" })
    .rotate()
    .resize({ width: THUMB_WIDTH, height: THUMB_MAX_HEIGHT, fit: "inside", withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY, effort: 5 })
    .toBuffer();
  fs.writeFileSync(target, output);
  return output.length;
}

async function runPool(items, worker, concurrency) {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const screenshots = collectScreenshots();

  const pending = [];
  for (const [key, url] of screenshots) {
    if (!fs.existsSync(path.join(OUT_DIR, `${key}.webp`))) pending.push([key, url]);
  }
  const todo = pending.slice(0, LIMIT);
  console.log(`${screenshots.size} apps with screenshots, ${pending.length} thumbnails missing, generating ${todo.length}...`);

  let created = 0;
  let bytes = 0;
  const failures = [];
  await runPool(
    todo,
    async ([key, url]) => {
      try {
        const size = await makeThumbnail(key, url);
        bytes += size;
        created++;
      } catch (err) {
        failures.push(`${url} — ${err.message}`);
      }
    },
    CONCURRENCY
  );

  // Delete thumbnails for screenshots that are no longer the first screenshot of any app
  let removed = 0;
  if (!Number.isFinite(LIMIT)) {
    for (const file of fs.readdirSync(OUT_DIR)) {
      if (!file.endsWith(".webp")) continue;
      if (!screenshots.has(file.slice(0, -5))) {
        fs.unlinkSync(path.join(OUT_DIR, file));
        removed++;
      }
    }
  }

  const available = Array.from(screenshots.keys())
    .filter((key) => fs.existsSync(path.join(OUT_DIR, `${key}.webp`)))
    .sort();
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify({ version: 1, thumbs: available }) + "\n", "utf8");

  console.log(`Created ${created} thumbnails (${(bytes / 1024 / 1024).toFixed(1)} MB), removed ${removed}, ${available.length} available.`);
  if (failures.length) {
    console.log(`${failures.length} screenshots could not be converted (the site uses the original URL for these):`);
    failures.forEach((line) => console.log(`  ${line}`));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
