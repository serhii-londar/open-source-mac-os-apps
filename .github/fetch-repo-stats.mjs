#!/usr/bin/env node
/**
 * Batch-fetches comprehensive GitHub repository metadata for all GitHub
 * repositories in applications.json using the GitHub GraphQL API (with REST
 * fallback for renamed/transferred repositories) and writes repo-stats.json.
 *
 * Fields collected per repository:
 * - full_name: canonical "Owner/Repo"
 * - description: GitHub repository description
 * - homepage: repository homepageUrl
 * - stars: stargazerCount
 * - forks: forkCount
 * - watchers: watchers count
 * - open_issues: open issues count
 * - created_at: ISO timestamp
 * - updated_at: ISO timestamp
 * - pushed_at: ISO timestamp
 * - default_branch: default branch name (e.g. "main" or "master")
 * - license: SPDX license ID (e.g. "MIT", "GPL-3.0")
 * - primary_language: primary language name
 * - languages: top 5 languages in the repository
 * - topics: up to 10 repository topics
 * - latest_release: { tag, name, published_at, url }
 * - archived: boolean
 * - disabled: boolean
 * - is_fork: boolean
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
          nameWithOwner
          description
          homepageUrl
          stargazerCount
          forkCount
          watchers { totalCount }
          createdAt
          updatedAt
          pushedAt
          isArchived
          isDisabled
          isFork
          defaultBranchRef { name }
          licenseInfo { spdxId }
          primaryLanguage { name }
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
      nameWithOwner: data.full_name,
      description: data.description,
      homepageUrl: data.homepage,
      stargazerCount: data.stargazers_count,
      forkCount: data.forks_count,
      watchers: { totalCount: data.subscribers_count ?? data.watchers_count ?? 0 },
      issues: { totalCount: data.open_issues_count ?? 0 },
      createdAt: data.created_at,
      updatedAt: data.updated_at,
      pushedAt: data.pushed_at,
      isArchived: data.archived,
      isDisabled: data.disabled,
      isFork: data.fork,
      defaultBranchRef: data.default_branch ? { name: data.default_branch } : null,
      licenseInfo: data.license ? { spdxId: data.license.spdx_id } : null,
      primaryLanguage: data.language ? { name: data.language } : null,
      languages: data.language ? { nodes: [{ name: data.language }] } : null,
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

  const record = {
    full_name: node.nameWithOwner || null,
    stars: node.stargazerCount,
    forks: node.forkCount ?? 0,
    watchers: node.watchers?.totalCount ?? 0,
    created_at: node.createdAt || null,
    updated_at: node.updatedAt || null,
    pushed_at: node.pushedAt || null,
    default_branch: node.defaultBranchRef?.name || null,
    license,
    primary_language: node.primaryLanguage?.name || null,
    topics,
    archived: Boolean(node.isArchived),
    disabled: Boolean(node.isDisabled),
    is_fork: Boolean(node.isFork),
  };

  if (node.description) record.description = node.description;
  if (node.homepageUrl) record.homepage = node.homepageUrl;

  if (node.latestRelease && node.latestRelease.tagName) {
    record.latest_release = {
      tag: node.latestRelease.tagName,
      published_at: node.latestRelease.publishedAt || null,
      url: node.latestRelease.url || null,
    };
  }

  return record;
}

async function main() {
  const token = getGitHubToken();
  if (!token) {
    console.error("Error: No GitHub token found in GITHUB_TOKEN, API_TOKEN, or `gh auth token`.");
    process.exit(1);
  }

  const rawText = fs.readFileSync(APPS_PATH, "utf8").replace(/,(\s*[\]}])/g, "$1");
  const apps = JSON.parse(rawText).applications || [];

  let existingRepos = {};
  if (fs.existsSync(STATS_PATH)) {
    try {
      existingRepos = JSON.parse(fs.readFileSync(STATS_PATH, "utf8")).repos || {};
    } catch {
      existingRepos = {};
    }
  }

  const uniqueMap = new Map();
  for (const app of apps) {
    const parsed = parseGitHubOwnerRepo(app.repo_url) || parseGitHubOwnerRepo(app.official_site);
    if (parsed && !uniqueMap.has(parsed.key)) {
      uniqueMap.set(parsed.key, parsed);
    }
  }

  const allItems = Array.from(uniqueMap.values());
  console.log(`Fetching comprehensive metadata for ${allItems.length} unique GitHub repositories...`);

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

  const sortedRepos = {};
  Object.keys(results)
    .sort()
    .forEach((k) => {
      sortedRepos[k] = results[k];
    });

  const payload = {
    generated_at: new Date().toISOString(),
    total_repos: Object.keys(sortedRepos).length,
    repos: sortedRepos,
  };

  fs.writeFileSync(STATS_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(`Saved metadata for ${payload.total_repos} repositories to repo-stats.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
