#!/usr/bin/env node
/**
 * Batch-fetches GitHub repository metadata for all GitHub repositories in
 * applications.json using the GitHub GraphQL API (with REST fallback for
 * renamed/transferred repositories) and writes repo-stats.json.
 *
 * Only the fields the GitHub Pages site (assets/app.js) and the README
 * generator (.github/main.swift) read are stored, one repository per line,
 * to keep the file small and its diffs readable:
 * - stars, forks
 * - created_at, updated_at, pushed_at: ISO timestamps
 * - license: SPDX license ID (e.g. "MIT", "GPL-3.0")
 * - topics: up to 8 repository topics
 * - archived: boolean
 * - latest_release: { tag, published_at, url }
 *
 * Usage:
 *   node .github/fetch-repo-stats.mjs                  # fetch and write
 *   node .github/fetch-repo-stats.mjs --reformat-only  # rewrite the existing file in the current format, no network
 *   node .github/fetch-repo-stats.mjs --missing-only   # fetch only repositories not yet in repo-stats.json (and drop unlisted ones);
 *                                                      # cheap enough to run on every push, the daily run refreshes everything
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = process.cwd();
const APPS_PATH = path.join(ROOT, "applications.json");
const STATS_PATH = path.join(ROOT, "repo-stats.json");
const BATCH_SIZE = 20;

function getGitHubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  if (process.env.API_TOKEN) return process.env.API_TOKEN.trim();
  try {
    return execSync("gh auth token", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

function parseGitHubOwnerRepo(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname !== "github.com" && parsed.hostname !== "www.github.com") return null;
    const parts = parsed.pathname
      .replace(/\.git$/i, "")
      .split("/")
      .filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const name = parts[1];
    return { owner, name, key: `${owner}/${name}`.toLowerCase() };
  } catch {
    return null;
  }
}

function escapeGraphQLString(str) {
  return String(str).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

async function fetchGraphQLBatch(batch, token, retries = 3) {
  const fields = batch
    .map(
      (item, idx) =>
        `r${idx}: repository(owner: "${escapeGraphQLString(item.owner)}", name: "${escapeGraphQLString(item.name)}") {
          stargazerCount
          forkCount
          createdAt
          updatedAt
          pushedAt
          isArchived
          licenseInfo { spdxId }
          repositoryTopics(first: 8) {
            nodes { topic { name } }
          }
          latestRelease {
            tagName
            publishedAt
            url
          }
        }`
    )
    .join("\n");

  const query = `query {\n${fields}\n}`;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "open-source-mac-os-apps-stats-fetcher",
      },
      body: JSON.stringify({ query }),
    });

    if (res.ok) {
      return res.json();
    }
    if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < retries) {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      continue;
    }
    throw new Error(`GraphQL HTTP ${res.status}: ${await res.text()}`);
  }
}

async function fetchRestFallback(item, token) {
  try {
    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(item.owner)}/${encodeURIComponent(item.name)}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "open-source-mac-os-apps-stats-fetcher",
      },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return formatRepoRecord({
      stargazerCount: data.stargazers_count,
      forkCount: data.forks_count,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
      pushedAt: data.pushed_at,
      isArchived: data.archived,
      licenseInfo: data.license ? { spdxId: data.license.spdx_id } : null,
      repositoryTopics: Array.isArray(data.topics)
        ? { nodes: data.topics.map((t) => ({ topic: { name: t } })) }
        : null,
      latestRelease: null,
    });
  } catch {
    return null;
  }
}

function formatRepoRecord(node) {
  if (!node || typeof node.stargazerCount !== "number") return null;

  const spdx = node.licenseInfo?.spdxId;
  const license = spdx && spdx !== "NOASSERTION" ? spdx : null;
  const topics = (node.repositoryTopics?.nodes || []).map((n) => n?.topic?.name).filter(Boolean);

  return slimRecord({
    stars: node.stargazerCount,
    forks: node.forkCount ?? 0,
    created_at: node.createdAt || null,
    updated_at: node.updatedAt || null,
    pushed_at: node.pushedAt || null,
    license,
    topics,
    archived: Boolean(node.isArchived),
    latest_release:
      node.latestRelease && node.latestRelease.tagName
        ? {
            tag: node.latestRelease.tagName,
            published_at: node.latestRelease.publishedAt || null,
            url: node.latestRelease.url || null,
          }
        : undefined,
  });
}

// Keep only the stored fields, in a fixed order so regenerated files diff cleanly
function slimRecord(record) {
  const slim = {
    stars: record.stars,
    forks: record.forks ?? 0,
    created_at: record.created_at || null,
    updated_at: record.updated_at || null,
    pushed_at: record.pushed_at || null,
    license: record.license || null,
    topics: Array.isArray(record.topics) ? record.topics : [],
    archived: Boolean(record.archived),
  };
  if (record.latest_release && record.latest_release.tag) {
    slim.latest_release = {
      tag: record.latest_release.tag,
      published_at: record.latest_release.published_at || null,
      url: record.latest_release.url || null,
    };
  }
  return slim;
}

function collectRepos(apps) {
  const uniqueMap = new Map();
  for (const app of apps) {
    const parsed = parseGitHubOwnerRepo(app.repo_url) || parseGitHubOwnerRepo(app.official_site);
    if (parsed && !uniqueMap.has(parsed.key)) {
      uniqueMap.set(parsed.key, parsed);
    }
  }
  return uniqueMap;
}

function readApps() {
  const rawText = fs.readFileSync(APPS_PATH, "utf8").replace(/,(\s*[\]}])/g, "$1");
  return JSON.parse(rawText).applications || [];
}

// generated_at is the time of the last full refresh: --missing-only runs keep it, so the workflow
// can tell when the stored stats are stale and a full refresh is due
function readGeneratedAt() {
  try {
    return JSON.parse(fs.readFileSync(STATS_PATH, "utf8")).generated_at || new Date().toISOString();
  } catch {
    return new Date().toISOString();
  }
}

function readExistingRepos() {
  if (!fs.existsSync(STATS_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(STATS_PATH, "utf8")).repos || {};
  } catch {
    return {};
  }
}

// Writes one repository per line: small file, readable diffs
function writeStats(results, wantedKeys, generatedAt) {
  const keys = Object.keys(results)
    .filter((k) => wantedKeys.has(k))
    .sort();
  const lines = keys.map((k) => `    ${JSON.stringify(k)}: ${JSON.stringify(slimRecord(results[k]))}`);
  const text =
    "{\n" +
    `  "generated_at": ${JSON.stringify(generatedAt)},\n` +
    `  "total_repos": ${keys.length},\n` +
    `  "repos": {\n${lines.join(",\n")}\n  }\n` +
    "}\n";
  fs.writeFileSync(STATS_PATH, text, "utf8");
  return keys.length;
}

async function main() {
  const apps = readApps();
  const existingRepos = readExistingRepos();
  const uniqueMap = collectRepos(apps);
  const wantedKeys = new Set(uniqueMap.keys());

  if (process.argv.includes("--reformat-only")) {
    const count = writeStats(existingRepos, wantedKeys, readGeneratedAt());
    console.log(`Reformatted repo-stats.json (${count} repositories)`);
    return;
  }

  const token = getGitHubToken();
  if (!token) {
    console.error("Error: No GitHub token found in GITHUB_TOKEN, API_TOKEN, or `gh auth token`.");
    process.exit(1);
  }

  const missingOnly = process.argv.includes("--missing-only");
  const previousGeneratedAt = readGeneratedAt();
  const allItems = Array.from(uniqueMap.values()).filter((item) => !missingOnly || !existingRepos[item.key]);

  if (missingOnly && allItems.length === 0) {
    // Nothing new: the file only changes when a repository was dropped
    const count = writeStats(existingRepos, wantedKeys, readGeneratedAt());
    console.log(`No new repositories, kept ${count} entries in repo-stats.json`);
    return;
  }

  console.log(`Fetching metadata for ${allItems.length} ${missingOnly ? "new" : "unique"} GitHub repositories...`);

  const results = { ...existingRepos };
  const missingForRest = [];

  for (let i = 0; i < allItems.length; i += BATCH_SIZE) {
    const batch = allItems.slice(i, i + BATCH_SIZE);
    const json = await fetchGraphQLBatch(batch, token);
    const data = json.data || {};

    batch.forEach((item, idx) => {
      const node = data[`r${idx}`];
      const formatted = formatRepoRecord(node);
      if (formatted) {
        results[item.key] = formatted;
      } else {
        missingForRest.push(item);
      }
    });

    process.stdout.write(`\rProcessed ${Math.min(i + BATCH_SIZE, allItems.length)} / ${allItems.length} via GraphQL...`);
  }
  console.log("");

  if (missingForRest.length > 0) {
    console.log(`Checking ${missingForRest.length} renamed/redirected repositories via REST fallback...`);
    let recovered = 0;
    for (let i = 0; i < missingForRest.length; i += 8) {
      const slice = missingForRest.slice(i, i + 8);
      await Promise.all(
        slice.map(async (item) => {
          const rec = await fetchRestFallback(item, token);
          if (rec) {
            results[item.key] = rec;
            recovered++;
          }
        })
      );
    }
    console.log(`Recovered ${recovered} moved/renamed repositories via REST.`);
  }

  // Repositories no longer listed in applications.json are dropped
  const count = writeStats(results, wantedKeys, missingOnly ? previousGeneratedAt : new Date().toISOString());
  console.log(`Saved metadata for ${count} repositories to repo-stats.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
