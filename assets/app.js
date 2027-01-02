/* ===== Awesome macOS Open Source Apps — Redesigned Application Logic ===== */
(function () {
  "use strict";

  const PAGE_SIZE = 24;
  // Pages loaded automatically while scrolling before a "Show more" button takes over,
  // so the footer stays reachable
  const AUTO_LOAD_PAGES = 4;
  const VALID_SORTS = new Set([
    "stars-desc",
    "forks-desc",
    "updated-desc",
    "created-desc",
    "name-asc",
    "name-desc",
    "screenshots-first",
    "shuffle",
  ]);

  const state = {
    apps: [],
    categories: [],
    categoryById: new Map(),
    childrenByParent: new Map(),
    activeCategory: "all",
    activeLanguages: new Set(),
    query: "",
    sort: "stars-desc",
    filterHasScreenshots: false,
    filterHideArchived: false,
    filterFavorites: false,
    favorites: new Set(),
    viewMode: "grid", // 'grid' | 'compact'
    expandedCategories: new Set(),
    thumbs: new Set(), // keys of generated thumbnails (thumbs/manifest.json)

    // Infinite scroll & rendering
    filteredApps: [],
    renderedCount: 0,
    autoLoadBudget: 0,
    observer: null,

    // App details panel & QuickLook lightbox
    detailApp: null,
    detailIndex: 0,
    quicklookApp: null,
    quicklookIndex: 0,
    pendingAppSlug: null,

    // Discover home
    browseAll: false,
    discoverBuilt: false,

    // Sidebar customization (stored in this browser)
    hiddenCategories: new Set(),
    editingCategories: false,
  };

  const LANG_ALIASES = {
    "objective_c": "objective-c",
    "objective-c1": "objective-c",
    "objective-c": "objective-c",
    "cpp": "c++",
    "c++": "c++",
    "c_sharp": "c#",
    "csharp": "c#",
    "coffee_script": "coffeescript",
    "coffeescript": "coffeescript",
    "golang": "go",
    "free-pascal": "pascal",
    "vim script": "vim script",
  };

  // Colors follow GitHub Linguist so the dots match what people see on GitHub
  const LANG_META = {
    "swift": { label: "Swift", color: "#F05138" },
    "objective-c": { label: "Objective-C", color: "#438EFF" },
    "javascript": { label: "JavaScript", color: "#F1E05A" },
    "typescript": { label: "TypeScript", color: "#3178C6" },
    "c++": { label: "C++", color: "#F34B7D" },
    "c": { label: "C", color: "#555555" },
    "c#": { label: "C#", color: "#178600" },
    "python": { label: "Python", color: "#3572A5" },
    "rust": { label: "Rust", color: "#DEA584" },
    "css": { label: "CSS", color: "#663399" },
    "java": { label: "Java", color: "#B07219" },
    "shell": { label: "Shell", color: "#89E051" },
    "go": { label: "Go", color: "#00ADD8" },
    "lua": { label: "Lua", color: "#000080" },
    "ruby": { label: "Ruby", color: "#701516" },
    "haskell": { label: "Haskell", color: "#5E5086" },
    "elm": { label: "Elm", color: "#60B5CC" },
    "clojure": { label: "Clojure", color: "#DB5855" },
    "coffeescript": { label: "CoffeeScript", color: "#244776" },
    "metal": { label: "Metal", color: "#8F14E9" },
    "applescript": { label: "AppleScript", color: "#101F1F" },
    "vim script": { label: "Vim Script", color: "#199F4B" },
    "html": { label: "HTML", color: "#E34C26" },
    "kotlin": { label: "Kotlin", color: "#A97BFF" },
    "dart": { label: "Dart", color: "#00B4AB" },
    "vue": { label: "Vue", color: "#41B883" },
    "php": { label: "PHP", color: "#4F5D95" },
    "scss": { label: "SCSS", color: "#C6538C" },
    "elixir": { label: "Elixir", color: "#6E4A7E" },
    "zig": { label: "Zig", color: "#EC915C" },
    "pascal": { label: "Pascal", color: "#E3F171" },
    "svelte": { label: "Svelte", color: "#FF3E00" },
    "nix": { label: "Nix", color: "#7E7EFF" },
  };
  const DEFAULT_LANG_COLOR = "#8E8E93";

  const AVATAR_COLORS = ["#007aff", "#5856d6", "#ff3b30", "#ff9500", "#34c759", "#af52de", "#5ac8fa", "#ff2d55"];

  let toastTimer = null;

  function showToast(message) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    toast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("visible");
      setTimeout(() => {
        toast.hidden = true;
      }, 200);
    }, 2400);
  }

  function avatarColor(seed) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  }

  function buildIconFallback(title) {
    const div = document.createElement("div");
    div.className = "app-icon-fallback";
    div.style.background = avatarColor(title || "?");
    div.textContent = (title || "?").trim().charAt(0).toUpperCase() || "?";
    return div;
  }

  function normalizeLanguage(raw) {
    const key = String(raw).trim().toLowerCase();
    return LANG_ALIASES[key] || key;
  }

  function languageMeta(normalized) {
    return LANG_META[normalized] || { label: titleCase(normalized), color: DEFAULT_LANG_COLOR };
  }

  function langDotHtml(lang) {
    return `<span class="lang-dot" style="--dot:${languageMeta(lang).color}" aria-hidden="true"></span>`;
  }

  // 53-bit string hash; must stay identical to cyrb53() in .github/generate-thumbnails.mjs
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

  // Small WebP generated by the repo-stats workflow, or null when it doesn't exist yet
  function thumbnailFor(screenshotUrl) {
    const key = cyrb53(screenshotUrl);
    return state.thumbs.has(key) ? `thumbs/${key}.webp` : null;
  }

  function prefersReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  // Re-render a container and put keyboard focus back on the equivalent element
  function rebuildPreservingFocus(container, build) {
    const active = document.activeElement;
    const key = active && container.contains(active) ? active.getAttribute("data-focus-key") : null;
    build();
    if (key) {
      const el = container.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);
      if (el) el.focus({ preventScroll: true });
    }
  }

  function titleCase(str) {
    return String(str)
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function slugify(str) {
    return String(str).trim().toLowerCase();
  }

  function appSlug(app) {
    const base = (app.title || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (base) return base;
    return slugify(getAppKey(app)).replace(/[^a-z0-9]+/g, "-");
  }

  function parseLenientJson(text) {
    return JSON.parse(text.replace(/,(\s*[\]}])/g, "$1"));
  }

  function sanitizeUrl(url) {
    if (!url || typeof url !== "string") return null;
    try {
      const parsed = new URL(url.trim());
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch (e) {
      /* ignore invalid URL */
    }
    return null;
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = String(str ?? "");
    return div.innerHTML;
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function highlightMatches(text, query) {
    const raw = String(text ?? "");
    if (!query) return escapeHtml(raw);
    const tokens = query
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    if (tokens.length === 0) return escapeHtml(raw);

    // Sort longest tokens first to prevent partial token clobbering
    const unique = Array.from(new Set(tokens)).sort((a, b) => b.length - a.length);
    const pattern = new RegExp(`(${unique.map(escapeRegExp).join("|")})`, "gi");
    const parts = raw.split(pattern);
    return parts
      .map((part, i) => (i % 2 === 1 ? `<mark class="search-highlight">${escapeHtml(part)}</mark>` : escapeHtml(part)))
      .join("");
  }

  async function fetchJson(path) {
    const res = await fetch(path, { cache: "no-cache" });
    if (!res.ok) throw new Error(`Failed to fetch ${path}: ${res.status}`);
    const text = await res.text();
    return parseLenientJson(text);
  }

  function getAppKey(app) {
    return app.repo_url || app.official_site || app.title;
  }

  // ===== URL State Sync & Deep Linking =====
  function loadStateFromUrl() {
    const params = new URLSearchParams(window.location.search);

    const cat = params.get("category");
    if (cat) state.activeCategory = slugify(cat);

    const langParam = params.get("lang");
    if (langParam) {
      state.activeLanguages.clear();
      langParam
        .split(",")
        .map((l) => normalizeLanguage(l))
        .filter(Boolean)
        .forEach((l) => state.activeLanguages.add(l));
    }

    const q = params.get("q");
    if (q !== null) {
      state.query = q.trim().toLowerCase();
      const input = document.getElementById("search");
      const clearBtn = document.getElementById("search-clear");
      if (input) input.value = q.trim();
      if (clearBtn) clearBtn.hidden = state.query.length === 0;
    }

    const sort = params.get("sort");
    if (sort && VALID_SORTS.has(sort)) {
      state.sort = sort;
      const select = document.getElementById("sort-select");
      if (select) select.value = sort;
    }

    if (params.get("shots") === "1") {
      state.filterHasScreenshots = true;
    }
    if (params.get("active") === "1") {
      state.filterHideArchived = true;
    }
    if (params.get("favs") === "1") {
      state.filterFavorites = true;
    }

    if (params.get("view") === "all") {
      state.browseAll = true;
    }

    const appParam = params.get("app");
    if (appParam) {
      state.pendingAppSlug = appParam.trim().toLowerCase();
    }
  }

  function currentUrl() {
    const params = new URLSearchParams();
    if (state.activeCategory && state.activeCategory !== "all") {
      params.set("category", state.activeCategory);
    }
    if (state.activeLanguages.size > 0) {
      params.set("lang", Array.from(state.activeLanguages).join(","));
    }
    if (state.query) {
      params.set("q", state.query);
    }
    if (state.sort && state.sort !== "stars-desc") {
      params.set("sort", state.sort);
    }
    if (state.filterHasScreenshots) {
      params.set("shots", "1");
    }
    if (state.filterHideArchived) {
      params.set("active", "1");
    }
    if (state.filterFavorites) {
      params.set("favs", "1");
    }
    if (state.browseAll) {
      params.set("view", "all");
    }
    const linkedApp = state.quicklookApp || state.detailApp;
    if (linkedApp) {
      params.set("app", linkedApp._slug);
    }

    const qs = params.toString();
    return qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  }

  function syncUrlState() {
    try {
      window.history.replaceState(window.history.state, "", currentUrl());
    } catch (e) {
      /* ignore history errors in restricted contexts */
    }
  }

  // ===== Overlay history =====
  // Opening the details panel or the lightbox adds a history entry, so the browser or phone
  // back button closes the overlay instead of leaving the site.
  const overlayHistory = { stack: [], ignorePops: 0 };

  function pushOverlayEntry(name) {
    try {
      window.history.pushState({ overlay: name }, "", currentUrl());
      overlayHistory.stack.push(name);
    } catch (e) {
      /* ignore history errors in restricted contexts */
    }
  }

  // Removes the overlay's entry from our stack; returns false when it had none
  function forgetOverlayEntry(name) {
    const index = overlayHistory.stack.lastIndexOf(name);
    if (index === -1) return false;
    overlayHistory.stack.splice(index, 1);
    return true;
  }

  // The overlay was closed from the page (close button, Escape, backdrop): step back past its entry
  function leaveOverlayEntry(name) {
    if (!forgetOverlayEntry(name)) {
      syncUrlState();
      return;
    }
    overlayHistory.ignorePops++;
    window.history.back();
  }

  function setupOverlayHistory() {
    window.addEventListener("popstate", () => {
      if (overlayHistory.ignorePops > 0) {
        // Our own history.back(); filters may have changed meanwhile, so rewrite the URL
        overlayHistory.ignorePops--;
        syncUrlState();
        return;
      }
      const quicklook = document.getElementById("quicklook-modal");
      const detail = document.getElementById("detail-modal");
      if (!quicklook.hidden) {
        closeQuickLook({ fromHistory: true });
      } else if (!detail.hidden) {
        closeDetail({ fromHistory: true });
      } else {
        // Forward button into an app entry
        const slug = new URLSearchParams(window.location.search).get("app");
        const app = slug && state.apps.find((a) => a._slug === slug);
        if (app) openDetail(app, { fromHistory: true });
      }
    });
  }

  function buildAppShareUrl(app) {
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("app", app._slug);
    return url.toString();
  }

  async function copyTextToClipboard(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
    } catch (e) {
      // Fallback for older browsers
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(successMsg);
    }
  }

  // Load favorites and view mode from localStorage
  function loadPersistedPreferences() {
    try {
      const savedFavs = localStorage.getItem("app_favorites");
      if (savedFavs) {
        const arr = JSON.parse(savedFavs);
        if (Array.isArray(arr)) state.favorites = new Set(arr);
      }
      const savedHidden = localStorage.getItem("hidden_categories");
      if (savedHidden) {
        const arr = JSON.parse(savedHidden);
        if (Array.isArray(arr)) state.hiddenCategories = new Set(arr.filter((id) => typeof id === "string"));
      }
      const savedView = localStorage.getItem("app_view_mode");
      if (savedView === "grid" || savedView === "compact") {
        state.viewMode = savedView;
      }
    } catch (e) {
      console.warn("Could not load preferences from localStorage", e);
    }
  }

  function toggleFavorite(app) {
    const key = getAppKey(app);
    const added = !state.favorites.has(key);
    if (!added) {
      state.favorites.delete(key);
    } else {
      state.favorites.add(key);
    }
    try {
      localStorage.setItem("app_favorites", JSON.stringify(Array.from(state.favorites)));
    } catch (e) {
      console.warn("Could not save favorites", e);
    }
    showToast(added ? `Added ${app.title} to Favorites` : `Removed ${app.title} from Favorites`);
    updateFavoritesUI();
    if (state.filterFavorites) {
      applyFilters();
    }
  }

  function updateFavoritesUI() {
    const favCountEl = document.getElementById("fav-count");
    const count = state.favorites.size;
    favCountEl.textContent = count;
    favCountEl.hidden = count === 0;

    // Update star buttons on currently rendered cards
    document.querySelectorAll(".fav-btn[data-app-key]").forEach((btn) => {
      const key = btn.getAttribute("data-app-key");
      const isFav = state.favorites.has(key);
      const app = state.apps.find((a) => a._key === key);
      const name = app ? app.title : "app";
      btn.classList.toggle("is-fav", isFav);
      btn.innerHTML = starIconSvg(isFav);
      btn.setAttribute("title", isFav ? "Remove from Favorites" : "Add to Favorites");
      btn.setAttribute("aria-label", `${isFav ? "Remove" : "Add"} ${name} ${isFav ? "from" : "to"} Favorites`);
      btn.setAttribute("aria-pressed", String(isFav));
    });
  }

  function parseGitHubKey(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return null;
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.hostname !== "github.com" && parsed.hostname !== "www.github.com") return null;
      const parts = parsed.pathname.replace(/\.git$/i, "").split("/").filter(Boolean);
      if (parts.length < 2) return null;
      return `${parts[0]}/${parts[1]}`.toLowerCase();
    } catch (e) {
      return null;
    }
  }

  function formatStars(count) {
    if (typeof count !== "number") return "";
    if (count >= 1000) {
      const k = count / 1000;
      return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, "")}k`;
    }
    return String(count);
  }

  function formatRelativeDate(dateStr) {
    if (!dateStr) return "";
    const ts = Date.parse(dateStr);
    if (Number.isNaN(ts)) return "";
    const days = Math.max(0, Math.floor((Date.now() - ts) / 86400000));
    if (days === 0) return "today";
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo ago`;
    const years = Math.max(1, Math.floor(days / 365));
    return `${years}y ago`;
  }

  // Screenshots are rendered with <img>, so drop video files and invalid URLs up front
  const VIDEO_EXT_RE = /\.(mov|mp4|m4v|webm|avi|mkv)(?:[?#]|$)/i;

  function isRenderableScreenshot(url) {
    const safe = sanitizeUrl(url);
    return Boolean(safe) && !VIDEO_EXT_RE.test(new URL(safe).pathname);
  }

  // Fallback title for category ids missing from api.json, e.g. "editors/rich-text" -> "Rich Text"
  function categoryTitleFromId(id) {
    const leaf = id.includes("/") ? id.slice(id.indexOf("/") + 1) : id;
    return leaf.split("--").map(titleCase).join(" / ");
  }

  async function loadData() {
    // Categories are generated from applications.json by .github/main.swift into api.json
    const [apiData, applicationsData, repoStatsData, thumbsData] = await Promise.all([
      fetchJson("api.json").catch(() => ({})),
      fetchJson("applications.json"),
      fetchJson("repo-stats.json").catch(() => ({ repos: {} })),
      fetchJson("thumbs/manifest.json").catch(() => ({ thumbs: [] })),
    ]);

    const repoStats = (repoStatsData && repoStatsData.repos) || {};
    renderDataUpdated(apiData.generated_at, repoStatsData && repoStatsData.generated_at);
    state.thumbs = new Set(Array.isArray(thumbsData.thumbs) ? thumbsData.thumbs : []);
    state.categories = (Array.isArray(apiData.categories) ? apiData.categories : [])
      .filter((cat) => cat && cat.id)
      .map((cat) => ({
        id: slugify(cat.id),
        title: cat.title || categoryTitleFromId(slugify(cat.id)),
        emoji: cat.emoji || "",
        parent: cat.parent ? slugify(cat.parent) : undefined,
      }));
    state.apps = applicationsData.applications || [];

    // Pre-calculate clean metadata and search index for high-speed filtering
    const slugCounts = new Map();
    state.apps.forEach((app, index) => {
      app._index = index;
      app._categoryList = (app.categories || []).map(slugify);
      app._categorySet = new Set(app._categoryList);
      app._languages = (app.languages || []).map(normalizeLanguage);
      app.screenshots = (app.screenshots || []).filter(isRenderableScreenshot);
      app._hasScreenshots = app.screenshots.length > 0;
      app._key = getAppKey(app);

      const ghKey = parseGitHubKey(app.repo_url) || parseGitHubKey(app.official_site);
      const stat = ghKey ? repoStats[ghKey] : null;
      app._stars = stat && typeof stat.stars === "number" ? stat.stars : null;
      app._forks = stat && typeof stat.forks === "number" ? stat.forks : null;
      app._watchers = stat && typeof stat.watchers === "number" ? stat.watchers : null;
      app._createdAt = (stat && stat.created_at) || null;
      app._updatedAt = (stat && stat.updated_at) || null;
      app._pushedAt = (stat && stat.pushed_at) || null;
      app._license = (stat && stat.license) || null;
      app._topics = (stat && Array.isArray(stat.topics) ? stat.topics : []).map((t) => String(t).toLowerCase());
      app._latestRelease = (stat && stat.latest_release) || null;
      app._archived = Boolean(stat && stat.archived);

      const baseSlug = appSlug(app);
      const seen = slugCounts.get(baseSlug) || 0;
      slugCounts.set(baseSlug, seen + 1);
      app._slug = seen === 0 ? baseSlug : `${baseSlug}-${seen + 1}`;

      app._titleLower = (app.title || "").toLowerCase();
      app._descLower = (app.short_description || "").toLowerCase();

      // Pre-tokenized search index string (includes GitHub topics and license)
      app._searchIndex = `${app._titleLower} ${app._descLower} ${app._categoryList.join(" ")} ${app._languages.join(" ")} ${app._topics.join(" ")} ${(app._license || "").toLowerCase()}`;
    });

    // Add category ids used by apps but missing from api.json (e.g. a stale api.json),
    // deriving the parent from the "parent/child" id format
    const knownIds = new Set(state.categories.map((cat) => cat.id));
    const addCategory = (cat) => {
      state.categories.push(cat);
      knownIds.add(cat.id);
    };
    state.apps.forEach((app) => {
      app._categoryList.forEach((id) => {
        if (knownIds.has(id)) return;
        const slash = id.indexOf("/");
        const parent = slash > 0 ? id.slice(0, slash) : undefined;
        if (parent && !knownIds.has(parent)) {
          addCategory({ id: parent, title: categoryTitleFromId(parent) });
        }
        addCategory({ id, title: categoryTitleFromId(id), parent });
      });
    });

    state.categories.forEach((cat) => {
      state.categoryById.set(cat.id, cat);
      if (cat.parent) {
        const list = state.childrenByParent.get(cat.parent) || [];
        list.push(cat);
        state.childrenByParent.set(cat.parent, list);
      }
    });

    // Validate URL category after loading categories
    if (state.activeCategory !== "all" && !state.categoryById.has(state.activeCategory)) {
      state.activeCategory = "all";
    }
    expandForCategory(state.activeCategory);
  }

  // Open the sidebar group that contains a category (or the category itself, if it has children)
  function expandForCategory(id) {
    const cat = state.categoryById.get(id);
    if (!cat) return;
    if (cat.parent) state.expandedCategories.add(cat.parent);
    if (state.childrenByParent.has(cat.id)) state.expandedCategories.add(cat.id);
  }

  function matchesNonCategoryFilters(app) {
    if (state.filterHasScreenshots && !app._hasScreenshots) return false;
    if (state.filterHideArchived && app._archived) return false;
    if (state.filterFavorites && !state.favorites.has(app._key)) return false;
    if (state.activeLanguages.size > 0) {
      let ok = false;
      for (const wanted of state.activeLanguages) {
        if (app._languages.includes(wanted)) { ok = true; break; }
      }
      if (!ok) return false;
    }
    if (state.query && !matchesQueryTokens(app, state.query)) return false;
    return true;
  }

  function categoryCount(id) {
    const wantChildren = state.childrenByParent.get(id);
    const idsToMatch = new Set([id]);
    if (wantChildren) wantChildren.forEach((c) => idsToMatch.add(c.id));
    return state.apps.filter((app) => {
      if (!matchesNonCategoryFilters(app)) return false;
      for (const wanted of idsToMatch) {
        if (app._categorySet.has(wanted)) return true;
      }
      return false;
    }).length;
  }

  function renderStats() {
    document.getElementById("stat-apps").textContent = state.apps.length;

    document.getElementById("stat-categories").textContent = state.categories.length;

    const langSet = new Set();
    state.apps.forEach((app) => app._languages.forEach((l) => langSet.add(l)));
    document.getElementById("stat-languages").textContent = langSet.size;
  }

  function renderSidebar() {
    const nav = document.getElementById("category-nav");
    rebuildPreservingFocus(nav, () => {
      const fragment = document.createDocumentFragment();

      const discoverRow = document.createElement("div");
      discoverRow.className = "cat-row";
      discoverRow.appendChild(makeCategoryButton({ id: "discover", title: "Discover", emoji: "🧭" }, false, null));
      fragment.appendChild(discoverRow);

      const allCount = state.apps.filter(matchesNonCategoryFilters).length;
      const allRow = document.createElement("div");
      allRow.className = "cat-row";
      allRow.appendChild(makeCategoryButton({ id: "all", title: "All Apps", emoji: "✨" }, false, allCount));
      fragment.appendChild(allRow);

      const roots = state.categories
        .filter((c) => !c.parent)
        .sort((a, b) => a.title.localeCompare(b.title));

      // While searching or filtering, hide categories with no matching apps instead of listing zeros
      const narrowing = Boolean(state.query) || state.activeLanguages.size > 0 || state.filterHasScreenshots || state.filterHideArchived || state.filterFavorites;
      const isActiveBranch = (c) =>
        c.id === state.activeCategory || (state.childrenByParent.get(c.id) || []).some((ch) => ch.id === state.activeCategory);
      const visible = (c) =>
        (isActiveBranch(c) || !state.hiddenCategories.has(c.id)) &&
        (!narrowing || c.id === state.activeCategory || categoryCount(c.id) > 0);

      roots.filter(visible).forEach((cat) => {
        const children = (state.childrenByParent.get(cat.id) || [])
          .filter(visible)
          .sort((a, b) => a.title.localeCompare(b.title));
        const group = document.createElement("div");
        group.className = "cat-group";
        const row = document.createElement("div");
        row.className = "cat-row";
        row.appendChild(makeCategoryButton(cat, false));
        row.appendChild(makeHideButton(cat));
        group.appendChild(row);

        if (children.length > 0) {
          const expanded = state.expandedCategories.has(cat.id);
          row.classList.add("has-children");
          const listId = `cat-children-${cat.id.replace(/[^a-z0-9-]/g, "-")}`;

          const toggle = document.createElement("button");
          toggle.type = "button";
          toggle.className = "cat-toggle";
          toggle.setAttribute("data-focus-key", `toggle:${cat.id}`);
          toggle.setAttribute("aria-expanded", String(expanded));
          toggle.setAttribute("aria-controls", listId);
          toggle.setAttribute("aria-label", `${expanded ? "Hide" : "Show"} ${cat.title} subcategories`);
          toggle.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 4 10 8 6 12"/></svg>';
          toggle.addEventListener("click", () => {
            if (state.expandedCategories.has(cat.id)) state.expandedCategories.delete(cat.id);
            else state.expandedCategories.add(cat.id);
            renderSidebar();
          });
          row.insertBefore(toggle, row.firstChild); // chevron before the icon

          const list = document.createElement("div");
          list.className = "cat-children";
          list.id = listId;
          list.setAttribute("role", "group");
          list.setAttribute("aria-label", `${cat.title} subcategories`);
          list.hidden = !expanded;
          children.forEach((child) => {
            const sub = document.createElement("div");
            sub.className = "cat-subrow";
            sub.append(makeCategoryButton(child, true), makeHideButton(child));
            list.appendChild(sub);
          });
          group.appendChild(list);
        }
        fragment.appendChild(group);
      });

      nav.replaceChildren(fragment);
    });
    renderSidebarFooter();
    revealActiveCategory();
  }

  function saveHiddenCategories() {
    try {
      localStorage.setItem("hidden_categories", JSON.stringify(Array.from(state.hiddenCategories)));
    } catch (e) { /* storage unavailable: hidden for this visit only */ }
  }

  function makeHideButton(cat) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cat-hide";
    btn.setAttribute("data-focus-key", `hide:${cat.id}`);
    btn.setAttribute("aria-label", `Hide ${cat.title} from the sidebar`);
    btn.title = "Hide from sidebar";
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.hiddenCategories.add(cat.id);
      saveHiddenCategories();
      showToast(`Hid ${cat.title}. Use Customize to bring it back.`);
      renderSidebar();
    });
    return btn;
  }

  // "Customize" toggles edit mode; hidden categories can be restored from here
  function renderSidebarFooter() {
    const footer = document.getElementById("sidebar-footer");
    if (!footer) return;
    const sidebar = document.getElementById("sidebar");
    sidebar.classList.toggle("is-editing", state.editingCategories);
    footer.replaceChildren();

    if (state.editingCategories && state.hiddenCategories.size > 0) {
      const title = document.createElement("div");
      title.className = "sidebar-footer-title";
      title.textContent = "Hidden categories";
      const list = document.createElement("div");
      list.className = "hidden-cats";
      Array.from(state.hiddenCategories)
        .map((id) => state.categoryById.get(id))
        .filter(Boolean)
        .sort((a, b) => a.title.localeCompare(b.title))
        .forEach((cat) => {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "hidden-cat";
          chip.setAttribute("aria-label", `Show ${cat.title} in the sidebar`);
          chip.innerHTML = `<span aria-hidden="true">+</span> ${escapeHtml(cat.title)}`;
          chip.addEventListener("click", () => {
            state.hiddenCategories.delete(cat.id);
            saveHiddenCategories();
            renderSidebar();
          });
          list.appendChild(chip);
        });
      footer.append(title, list);
    }

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "cat-customize";
    toggle.setAttribute("aria-pressed", String(state.editingCategories));
    const hiddenCount = state.hiddenCategories.size;
    toggle.textContent = state.editingCategories ? "Done" : hiddenCount ? `Customize · ${hiddenCount} hidden` : "Customize";
    toggle.addEventListener("click", () => {
      state.editingCategories = !state.editingCategories;
      renderSidebar();
    });
    footer.appendChild(toggle);
  }

  function makeCategoryButton(cat, isChild, knownCount) {
    const btn = document.createElement("button");
    btn.type = "button";
    const isDiscoverItem = cat.id === "discover";
    const count = typeof knownCount === "number" ? knownCount : isDiscoverItem ? 0 : categoryCount(cat.id);
    const discoverNow = isDiscoverView();
    const active = isDiscoverItem ? discoverNow : state.activeCategory === cat.id && !(cat.id === "all" && discoverNow);
    btn.className =
      "cat-item" +
      (isChild ? " child" : "") +
      (active ? " active" : "") +
      (count === 0 && !isDiscoverItem ? " empty-cat" : "");
    btn.setAttribute("data-focus-key", `item:${cat.id}`);
    btn.setAttribute("aria-pressed", String(active));
    const emoji = cat.emoji ? `<span class="cat-emoji" aria-hidden="true">${escapeHtml(cat.emoji)}</span>` : "";
    btn.innerHTML = `<span class="cat-label">${emoji}<span class="cat-name">${escapeHtml(cat.title)}</span></span>${isDiscoverItem ? "" : `<span class="count">${count}</span>`}`;
    btn.addEventListener("click", () => (isDiscoverItem ? goDiscover() : selectCategory(cat.id)));
    return btn;
  }

  // Scroll the sidebar (vertical on desktop, horizontal strip on small screens) so the
  // selected category is visible, e.g. after opening a ?category= link
  function revealActiveCategory() {
    const nav = document.getElementById("category-nav");
    const active = nav.querySelector(".cat-item.active");
    if (!active) return;
    const horizontal = nav.scrollWidth > nav.clientWidth + 1;
    const scroller = horizontal ? nav : document.getElementById("sidebar");
    const sRect = scroller.getBoundingClientRect();
    const aRect = active.getBoundingClientRect();
    if (horizontal) {
      if (aRect.left < sRect.left || aRect.right > sRect.right) {
        scroller.scrollLeft += aRect.left - sRect.left - (sRect.width - aRect.width) / 2;
      }
    } else if (scroller.scrollHeight > scroller.clientHeight + 1) {
      if (aRect.top < sRect.top || aRect.bottom > sRect.bottom) {
        scroller.scrollTop += aRect.top - sRect.top - (sRect.height - aRect.height) / 2;
      }
    }
  }

  function selectCategory(id) {
    state.activeCategory = id;
    if (id === "all") state.browseAll = true;
    expandForCategory(id);
    renderSidebar();
    renderLanguageFilter();
    renderActiveFilters();
    applyFilters();
  }

  function toggleLanguageFilter(lang) {
    if (state.activeLanguages.has(lang)) state.activeLanguages.delete(lang);
    else state.activeLanguages.add(lang);
    renderSidebar();
    renderLanguageFilter();
    renderActiveFilters();
    applyFilters();
  }

  // All languages, most used first, inside the Filters panel
  function renderLanguageFilter() {
    const counts = new Map();
    state.apps.forEach((app) => {
      app._languages.forEach((lang) => counts.set(lang, (counts.get(lang) || 0) + 1));
    });
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

    const container = document.getElementById("lang-filter");
    rebuildPreservingFocus(container, () => {
      const fragment = document.createDocumentFragment();
      sorted.forEach(([lang, count]) => {
        const meta = languageMeta(lang);
        const option = document.createElement("button");
        option.type = "button";
        const active = state.activeLanguages.has(lang);
        option.className = "lang-option" + (active ? " active" : "");
        option.setAttribute("data-focus-key", `lang:${lang}`);
        option.setAttribute("aria-pressed", String(active));
        option.innerHTML = `${langDotHtml(lang)}<span class="lang-option-name">${escapeHtml(meta.label)}</span><span class="lang-option-count">${count}</span>`;
        option.addEventListener("click", () => toggleLanguageFilter(lang));
        fragment.appendChild(option);
      });
      container.replaceChildren(fragment);
    });

    const clearBtn = document.getElementById("clear-languages");
    if (clearBtn) clearBtn.hidden = state.activeLanguages.size === 0;
    updateFilterCount();
  }

  function updateFilterCount() {
    const count = state.activeLanguages.size + (state.filterHasScreenshots ? 1 : 0) + (state.filterHideArchived ? 1 : 0);
    const badge = document.getElementById("filter-count");
    const btn = document.getElementById("filter-menu-btn");
    if (badge) {
      badge.textContent = count;
      badge.hidden = count === 0;
    }
    if (btn) {
      btn.classList.toggle("active", count > 0);
      btn.setAttribute("aria-label", count > 0 ? `Filters, ${count} active` : "Filters");
    }
  }

  function renderActiveFilters() {
    const container = document.getElementById("active-filters");
    container.innerHTML = "";

    const chips = [];
    if (state.activeCategory !== "all") {
      const cat = state.categoryById.get(state.activeCategory);
      chips.push({ label: `Category: ${cat ? cat.title : state.activeCategory}`, onRemove: () => selectCategory("all") });
    }
    state.activeLanguages.forEach((lang) => {
      chips.push({
        label: languageMeta(lang).label,
        onRemove: () => toggleLanguageFilter(lang),
      });
    });
    if (state.filterHasScreenshots) {
      chips.push({
        label: "With screenshots",
        onRemove: () => {
          state.filterHasScreenshots = false;
          updateQuickTogglesUI();
          renderSidebar();
          renderActiveFilters();
          applyFilters();
        },
      });
    }
    if (state.filterHideArchived) {
      chips.push({
        label: "Hide archived",
        onRemove: () => {
          state.filterHideArchived = false;
          updateQuickTogglesUI();
          renderSidebar();
          renderActiveFilters();
          applyFilters();
        },
      });
    }
    if (state.filterFavorites) {
      chips.push({
        label: "Favorites only",
        onRemove: () => {
          state.filterFavorites = false;
          updateQuickTogglesUI();
          renderSidebar();
          renderActiveFilters();
          applyFilters();
        },
      });
    }
    if (state.query) {
      chips.push({ label: `"${state.query}"`, onRemove: clearSearch });
    }

    container.hidden = chips.length === 0;
    if (chips.length === 0) return;

    chips.forEach(({ label, onRemove }) => {
      const chip = document.createElement("span");
      chip.className = "filter-chip";
      const text = document.createElement("span");
      text.textContent = label;
      const removeBtn = document.createElement("button");
      removeBtn.setAttribute("aria-label", `Remove filter ${label}`);
      removeBtn.textContent = "✕";
      removeBtn.addEventListener("click", onRemove);
      chip.appendChild(text);
      chip.appendChild(removeBtn);
      container.appendChild(chip);
    });

    if (chips.length > 1) {
      const clearAll = document.createElement("button");
      clearAll.className = "clear-all-chip";
      clearAll.textContent = "Clear all";
      clearAll.addEventListener("click", resetAllFilters);
      container.appendChild(clearAll);
    }
  }

  function matchesQueryTokens(app, query) {
    const tokens = query.split(/\s+/).filter(Boolean);
    for (let i = 0; i < tokens.length; i++) {
      if (!app._searchIndex.includes(tokens[i])) return false;
    }
    return true;
  }

  function computeSearchScore(app, query) {
    if (!query) return 0;
    let score = 0;
    const title = app._titleLower;
    const desc = app._descLower;

    if (title === query) score += 120;
    else if (title.startsWith(query)) score += 75;
    else if (title.includes(query)) score += 45;

    const tokens = query.split(/\s+/).filter(Boolean);
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (title === tok) score += 40;
      else if (title.startsWith(tok)) score += 25;
      else if (title.includes(tok)) score += 15;

      if (app._categorySet.has(tok)) score += 18;
      if (app._languages.includes(tok)) score += 18;
      if (app._topics && app._topics.includes(tok)) score += 14;
      if (desc.includes(tok)) score += 6;
    }
    if (app._hasScreenshots) score += 2;
    return score;
  }

  function matchesFilters(app) {
    if (!matchesNonCategoryFilters(app)) return false;

    if (state.activeCategory !== "all") {
      const children = state.childrenByParent.get(state.activeCategory);
      let ok = app._categorySet.has(state.activeCategory);
      if (!ok && children) ok = children.some((c) => app._categorySet.has(c.id));
      if (!ok) return false;
    }

    return true;
  }

  function sortApps(apps) {
    // When searching, rank by search relevance first, then by stars
    if (state.query && (state.sort === "stars-desc" || state.sort === "name-asc")) {
      return apps.slice().sort((a, b) => {
        const diff = computeSearchScore(b, state.query) - computeSearchScore(a, state.query);
        if (diff !== 0) return diff;
        const starDiff = (b._stars ?? -1) - (a._stars ?? -1);
        if (starDiff !== 0) return starDiff;
        return (a.title || "").localeCompare(b.title || "");
      });
    }
    if (state.sort === "stars-desc") {
      return apps.slice().sort((a, b) => {
        const starDiff = (b._stars ?? -1) - (a._stars ?? -1);
        if (starDiff !== 0) return starDiff;
        return (a.title || "").localeCompare(b.title || "");
      });
    }
    if (state.sort === "forks-desc") {
      return apps.slice().sort((a, b) => {
        const forkDiff = (b._forks ?? -1) - (a._forks ?? -1);
        if (forkDiff !== 0) return forkDiff;
        return (b._stars ?? -1) - (a._stars ?? -1);
      });
    }
    if (state.sort === "updated-desc") {
      return apps.slice().sort((a, b) => {
        const aDate = a._pushedAt || a._updatedAt || "";
        const bDate = b._pushedAt || b._updatedAt || "";
        if (aDate !== bDate) return bDate.localeCompare(aDate);
        return (b._stars ?? -1) - (a._stars ?? -1);
      });
    }
    if (state.sort === "created-desc") {
      return apps.slice().sort((a, b) => {
        const aDate = a._createdAt || "";
        const bDate = b._createdAt || "";
        if (aDate !== bDate) return bDate.localeCompare(aDate);
        return (b._stars ?? -1) - (a._stars ?? -1);
      });
    }
    if (state.sort === "shuffle") {
      const shuffled = apps.slice();
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      return shuffled;
    }
    if (state.sort === "screenshots-first") {
      return apps.slice().sort((a, b) => {
        if (a._hasScreenshots && !b._hasScreenshots) return -1;
        if (!a._hasScreenshots && b._hasScreenshots) return 1;
        const starDiff = (b._stars ?? -1) - (a._stars ?? -1);
        if (starDiff !== 0) return starDiff;
        return (a.title || "").localeCompare(b.title || "");
      });
    }
    const dir = state.sort === "name-desc" ? -1 : 1;
    return apps.slice().sort((a, b) => dir * (a.title || "").localeCompare(b.title || ""));
  }

  function githubIconSvg() {
    return '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';
  }

  function globeIconSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/></svg>';
  }

  function appStoreIconSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8h12l1 12H5L6 8z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/></svg>';
  }

  function shareIconSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';
  }

  function downloadIconSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
  }

  function arrowRightIconSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>';
  }

  function linkIconSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
  }

  function starIconSvg(filled) {
    return filled
      ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
  }

  function formatReleaseTag(tag) {
    const clean = String(tag || "").trim();
    if (clean.length <= 16) return clean;
    return clean.slice(0, 15) + "…";
  }

  function extractRepoSlug(url) {
    if (!url) return "";
    try {
      const parsed = new URL(url);
      if (parsed.hostname.includes("github.com") || parsed.hostname.includes("gitlab.com") || parsed.hostname.includes("codeberg.org")) {
        const parts = parsed.pathname.split("/").filter(Boolean);
        if (parts.length >= 2) return `${parts[0]}/${parts[1]}`;
      }
      return parsed.hostname.replace(/^www\./, "");
    } catch (e) {
      return "";
    }
  }

  function releaseInfo(app, repoUrl) {
    if (!app._latestRelease || !app._latestRelease.tag) return null;
    const url = sanitizeUrl(app._latestRelease.url) || (repoUrl ? `${repoUrl.replace(/\/$/, "")}/releases/latest` : null);
    if (!url) return null;
    const date = app._latestRelease.published_at ? app._latestRelease.published_at.slice(0, 10) : "";
    return { url, tag: app._latestRelease.tag, date };
  }

  function buildAppIcon(app, className) {
    const iconUrl = sanitizeUrl(app.icon_url);
    const fallback = () => {
      const fb = buildIconFallback(app.title);
      fb.classList.add(`${className}-fallback`);
      return fb;
    };
    if (!iconUrl) return fallback();
    const img = document.createElement("img");
    img.className = className;
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.src = iconUrl;
    img.alt = "";
    img.onerror = () => img.replaceWith(fallback());
    return img;
  }

  function createLink(href, className, html, label) {
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.className = className;
    a.innerHTML = html;
    if (label) a.setAttribute("aria-label", label);
    return a;
  }

  // Card header for apps without a usable screenshot: a soft accent wash with the app icon
  function renderBanner(media, app, repoUrl, siteUrl) {
    media.replaceChildren();
    media.classList.remove("loading-shimmer");
    media.classList.add("is-banner");
    media.style.setProperty("--app-accent", avatarColor(app.title || "?"));
    media.appendChild(buildAppIcon(app, "banner-icon"));
    const slug = document.createElement("span");
    slug.className = "banner-slug";
    slug.textContent = extractRepoSlug(repoUrl || siteUrl) || app.title || "";
    media.appendChild(slug);
  }

  function buildCard(app) {
    const card = document.createElement("article");
    card.className = "app-card" + (app._hasScreenshots ? " has-shot" : " no-shot") + (app._archived ? " is-archived" : "");
    card.setAttribute("data-app-slug", app._slug);

    const repoUrl = sanitizeUrl(app.repo_url);
    const siteUrl = sanitizeUrl(app.official_site);
    const storeUrl = sanitizeUrl(app.app_store_url);
    const title = app.title || "Untitled";

    // Media: first screenshot (opens Quick Look) or a banner
    const media = document.createElement("div");
    media.className = "card-media";
    if (app._hasScreenshots) {
      media.classList.add("loading-shimmer");
      media.setAttribute("role", "button");
      media.setAttribute("tabindex", "0");
      media.setAttribute("aria-label", `View screenshots of ${title}`);

      const original = app.screenshots[0];
      const thumb = thumbnailFor(original);
      let usingThumb = Boolean(thumb);
      const shot = document.createElement("img");
      shot.className = "card-screenshot";
      shot.loading = "lazy";
      shot.decoding = "async";
      shot.referrerPolicy = "no-referrer";
      shot.alt = "";
      shot.onload = () => media.classList.remove("loading-shimmer");
      shot.onerror = () => {
        if (usingThumb) {
          usingThumb = false;
          shot.src = original;
          return;
        }
        // Screenshot unavailable: show the banner; clicking the card then opens the details panel
        media.removeAttribute("role");
        media.removeAttribute("tabindex");
        media.removeAttribute("aria-label");
        media.dataset.failed = "true";
        renderBanner(media, app, repoUrl, siteUrl);
      };
      shot.src = thumb || original;
      media.appendChild(shot);

      if (app.screenshots.length > 1) {
        const badge = document.createElement("div");
        badge.className = "screenshot-badge";
        badge.setAttribute("aria-hidden", "true");
        badge.textContent = `1 / ${app.screenshots.length}`;
        media.appendChild(badge);
      }

      const overlay = document.createElement("div");
      overlay.className = "screenshot-hover-overlay";
      overlay.setAttribute("aria-hidden", "true");
      overlay.innerHTML = `<span class="screenshot-quicklook-pill"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg> Quick Look</span>`;
      media.appendChild(overlay);

      media.addEventListener("click", (e) => {
        if (media.dataset.failed) return; // handled by the card click
        e.stopPropagation();
        openQuickLook(app, 0);
      });
      media.addEventListener("keydown", (e) => {
        if (media.dataset.failed) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openQuickLook(app, 0);
        }
      });
    } else {
      renderBanner(media, app, repoUrl, siteUrl);
    }
    card.appendChild(media);

    const body = document.createElement("div");
    body.className = "app-card-body";

    // Head: icon, title (opens details), categories, favorite
    const head = document.createElement("div");
    head.className = "app-card-head";
    head.appendChild(buildAppIcon(app, "app-icon"));

    const titleWrap = document.createElement("div");
    titleWrap.className = "app-title-wrap";
    const titleH3 = document.createElement("h3");
    titleH3.className = "app-title";
    const titleLink = document.createElement("a");
    titleLink.className = "app-title-link";
    titleLink.href = `?app=${encodeURIComponent(app._slug)}`;
    titleLink.innerHTML = highlightMatches(title, state.query);
    titleLink.addEventListener("click", (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // let the browser open a new tab
      e.preventDefault();
      openDetail(app);
    });
    titleH3.appendChild(titleLink);
    titleWrap.appendChild(titleH3);

    if (app._categoryList.length > 0) {
      const catRow = document.createElement("div");
      catRow.className = "app-cat-row";
      app._categoryList.slice(0, 2).forEach((catId) => {
        const catObj = state.categoryById.get(catId);
        const catBtn = document.createElement("button");
        catBtn.type = "button";
        catBtn.className = "app-cat-btn" + (state.activeCategory === catId ? " active" : "");
        catBtn.textContent = catObj ? catObj.title : titleCase(catId);
        catBtn.title = `Show all ${catBtn.textContent} apps`;
        catBtn.addEventListener("click", () => {
          selectCategory(state.activeCategory === catId ? "all" : catId);
        });
        catRow.appendChild(catBtn);
      });
      if (app._categoryList.length > 2) {
        const more = document.createElement("span");
        more.className = "app-cat-more";
        more.textContent = `+${app._categoryList.length - 2}`;
        more.title = app._categoryList
          .slice(2)
          .map((id) => (state.categoryById.get(id) || { title: titleCase(id) }).title)
          .join(", ");
        catRow.appendChild(more);
      }
      titleWrap.appendChild(catRow);
    }
    head.appendChild(titleWrap);

    const isFav = state.favorites.has(app._key);
    const favBtn = document.createElement("button");
    favBtn.type = "button";
    favBtn.className = "fav-btn" + (isFav ? " is-fav" : "");
    favBtn.setAttribute("data-app-key", app._key);
    favBtn.setAttribute("title", isFav ? "Remove from Favorites" : "Add to Favorites");
    favBtn.setAttribute("aria-label", `${isFav ? "Remove" : "Add"} ${title} ${isFav ? "from" : "to"} Favorites`);
    favBtn.innerHTML = starIconSvg(isFav);
    favBtn.addEventListener("click", () => toggleFavorite(app));
    head.appendChild(favBtn);
    body.appendChild(head);

    const desc = document.createElement("p");
    desc.className = "app-desc";
    desc.innerHTML = highlightMatches(app.short_description || "", state.query);
    body.appendChild(desc);

    // Meta: stars, up to two languages (filter buttons), last activity
    const meta = document.createElement("div");
    meta.className = "app-meta";
    if (typeof app._stars === "number") {
      const stars = document.createElement("span");
      stars.className = "meta-stars";
      stars.title = `${app._stars.toLocaleString()} stars` + (typeof app._forks === "number" ? ` · ${app._forks.toLocaleString()} forks` : "");
      stars.innerHTML = `<span aria-hidden="true">★</span> ${escapeHtml(formatStars(app._stars))}<span class="visually-hidden"> stars</span>`;
      meta.appendChild(stars);
    }
    app._languages.slice(0, 2).forEach((lang) => {
      const langMeta = languageMeta(lang);
      const tag = document.createElement("button");
      tag.type = "button";
      const isActive = state.activeLanguages.has(lang);
      tag.className = "meta-lang" + (isActive ? " active" : "");
      tag.setAttribute("aria-pressed", String(isActive));
      tag.title = `${isActive ? "Remove" : "Filter by"} ${langMeta.label}`;
      tag.innerHTML = `${langDotHtml(lang)}${escapeHtml(langMeta.label)}`;
      tag.addEventListener("click", () => toggleLanguageFilter(lang));
      meta.appendChild(tag);
    });
    if (app._archived) {
      const archived = document.createElement("span");
      archived.className = "meta-archived";
      archived.title = "This GitHub repository has been archived by its owner";
      archived.textContent = "Archived";
      meta.appendChild(archived);
    } else if (app._pushedAt) {
      const rel = formatRelativeDate(app._pushedAt);
      if (rel) {
        const updated = document.createElement("span");
        updated.className = "meta-updated";
        updated.title = `Last commit on ${app._pushedAt.slice(0, 10)}`;
        updated.textContent = rel === "today" ? "Updated today" : `Updated ${rel}`;
        meta.appendChild(updated);
      }
    }
    body.appendChild(meta);

    // Actions: one primary action, a source link, and details
    const links = document.createElement("div");
    links.className = "app-links";
    const release = releaseInfo(app, repoUrl);
    if (release) {
      const dl = createLink(
        release.url,
        "btn-action btn-download-release",
        `${downloadIconSvg()}<span class="btn-label">Download</span>`,
        `Download ${title} ${release.tag}`
      );
      dl.title = `Download ${release.tag}` + (release.date ? ` (released ${release.date})` : "");
      links.appendChild(dl);
    }
    if (repoUrl) {
      const repo = createLink(repoUrl, "btn-action btn-repo", `${githubIconSvg()}<span class="btn-label">Repo</span>`, `${title} source code`);
      repo.title = extractRepoSlug(repoUrl) || "Source code";
      links.appendChild(repo);
    } else if (siteUrl) {
      links.appendChild(createLink(siteUrl, "btn-action btn-repo", `${globeIconSvg()}<span class="btn-label">Website</span>`, `${title} website`));
    }
    if (storeUrl) {
      links.appendChild(createLink(storeUrl, "btn-action btn-repo", `${appStoreIconSvg()}<span class="btn-label">App Store</span>`, `${title} on the Mac App Store`));
    }
    const detailsBtn = document.createElement("button");
    detailsBtn.type = "button";
    detailsBtn.className = "btn-action btn-details";
    detailsBtn.setAttribute("aria-label", `Show details for ${title}`);
    detailsBtn.title = "Details";
    detailsBtn.innerHTML = `<span class="btn-label">Details</span>${arrowRightIconSvg()}`;
    detailsBtn.addEventListener("click", () => openDetail(app));
    links.appendChild(detailsBtn);
    body.appendChild(links);

    card.appendChild(body);

    // Clicking anywhere else on the card opens the details panel
    card.addEventListener("click", (e) => {
      if (e.target.closest("a, button, input, select, [role='button']")) return;
      if (String(window.getSelection ? window.getSelection() : "").length > 0) return; // keep text selectable
      openDetail(app);
    });

    return card;
  }

  // Progressive infinite scroll rendering
  function applyFilters() {
    state.filteredApps = sortApps(state.apps.filter(matchesFilters));
    syncUrlState();

    const discover = isDiscoverView();
    toggleDiscoverUI(discover);
    if (discover) {
      renderDiscover();
      return;
    }

    const grid = document.getElementById("app-grid");
    const empty = document.getElementById("empty-state");
    const resultCount = document.getElementById("result-count");

    grid.innerHTML = "";
    state.renderedCount = 0;
    state.autoLoadBudget = AUTO_LOAD_PAGES;

    if (state.filteredApps.length === 0) {
      grid.hidden = true;
      empty.hidden = false;
      if (state.observer) state.observer.disconnect();
      updateLoadMore();
    } else {
      grid.hidden = false;
      empty.hidden = true;
      renderNextChunk();
      setupIntersectionObserver();
    }

    resultCount.textContent = `${state.filteredApps.length} of ${state.apps.length} apps`;
  }

  // Appends the next page of cards and returns the first new card
  function renderNextChunk() {
    if (state.renderedCount >= state.filteredApps.length) return null;

    const grid = document.getElementById("app-grid");
    const nextSlice = state.filteredApps.slice(state.renderedCount, state.renderedCount + PAGE_SIZE);
    const fragment = document.createDocumentFragment();

    nextSlice.forEach((app) => {
      fragment.appendChild(buildCard(app));
    });

    const firstNew = fragment.firstElementChild;
    grid.appendChild(fragment);
    state.renderedCount += nextSlice.length;

    // Disconnect observer if all items have been rendered
    if (state.renderedCount >= state.filteredApps.length && state.observer) {
      state.observer.disconnect();
    }
    updateLoadMore();
    return firstNew;
  }

  function updateLoadMore() {
    const btn = document.getElementById("load-more");
    if (!btn) return;
    const remaining = state.filteredApps.length - state.renderedCount;
    btn.hidden = remaining <= 0;
    btn.textContent = `Show more apps (${remaining} more)`;
  }

  function setupLoadMore() {
    document.getElementById("load-more").addEventListener("click", () => {
      const firstNew = renderNextChunk();
      // Resume automatic loading for a few more pages
      state.autoLoadBudget = AUTO_LOAD_PAGES;
      // Move keyboard focus to the first new app instead of leaving it below the list
      const link = firstNew && firstNew.querySelector(".app-title-link");
      if (link) link.focus();
    });
  }

  function setupIntersectionObserver() {
    if (state.observer) state.observer.disconnect();

    const sentinel = document.getElementById("scroll-sentinel");
    if (!sentinel) return;

    state.observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && state.autoLoadBudget > 0) {
          state.autoLoadBudget--;
          renderNextChunk();
        }
      });
    }, {
      rootMargin: "600px", // Pre-render before reaching the bottom
    });

    state.observer.observe(sentinel);
  }

  function updateQuickTogglesUI() {
    const shotSwitch = document.getElementById("filter-has-screenshots");
    if (shotSwitch) shotSwitch.setAttribute("aria-checked", String(state.filterHasScreenshots));
    const archivedSwitch = document.getElementById("filter-hide-archived");
    if (archivedSwitch) archivedSwitch.setAttribute("aria-checked", String(state.filterHideArchived));
    const favBtn = document.getElementById("filter-favorites");
    if (favBtn) {
      favBtn.classList.toggle("active", state.filterFavorites);
      favBtn.setAttribute("aria-pressed", String(state.filterFavorites));
    }
    updateFilterCount();
  }

  function refreshAfterFilterChange() {
    updateQuickTogglesUI();
    renderSidebar();
    renderLanguageFilter();
    renderActiveFilters();
    applyFilters();
  }

  // ===== Filters popover (switches + languages) =====
  const filterMenu = { close() {}, isOpen: () => false };

  function setupFilterMenu() {
    const menu = document.getElementById("filter-menu");
    const btn = document.getElementById("filter-menu-btn");
    const panel = document.getElementById("filter-panel");

    function open() {
      if (sortMenu.isOpen()) sortMenu.close(false);
      panel.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      const first = panel.querySelector("button");
      if (first) first.focus();
    }

    function close(returnFocus) {
      if (panel.hidden) return;
      panel.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      if (returnFocus) btn.focus();
    }

    filterMenu.close = close;
    filterMenu.isOpen = () => !panel.hidden;

    btn.addEventListener("click", () => (panel.hidden ? open() : close(false)));
    document.getElementById("filter-done").addEventListener("click", () => close(true));
    document.getElementById("filter-reset").addEventListener("click", () => {
      state.activeLanguages.clear();
      state.filterHasScreenshots = false;
      state.filterHideArchived = false;
      refreshAfterFilterChange();
    });
    document.getElementById("clear-languages").addEventListener("click", () => {
      state.activeLanguages.clear();
      refreshAfterFilterChange();
      btn.focus();
      open();
    });
    // composedPath() still contains the panel when the clicked option was re-rendered away
    document.addEventListener("click", (e) => {
      if (!panel.hidden && !e.composedPath().includes(menu)) close(false);
    });
  }

  function clearSearch() {
    const input = document.getElementById("search");
    const clearBtn = document.getElementById("search-clear");
    input.value = "";
    state.query = "";
    clearBtn.hidden = true;
    renderSidebar();
    renderActiveFilters();
    applyFilters();
  }

  function resetAllFilters() {
    state.browseAll = false;
    state.activeCategory = "all";
    state.activeLanguages.clear();
    state.filterHasScreenshots = false;
    state.filterHideArchived = false;
    state.filterFavorites = false;
    state.query = "";
    document.getElementById("search").value = "";
    document.getElementById("search-clear").hidden = true;
    updateQuickTogglesUI();
    renderSidebar();
    renderLanguageFilter();
    renderActiveFilters();
    applyFilters();
  }

  function debounce(fn, delay) {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  }

  function setupSearch() {
    const input = document.getElementById("search");
    const clearBtn = document.getElementById("search-clear");

    const debouncedFilter = debounce(() => {
      renderSidebar();
      renderActiveFilters();
      applyFilters();
    }, 120);

    input.addEventListener("input", () => {
      state.query = input.value.trim().toLowerCase();
      clearBtn.hidden = state.query.length === 0;
      debouncedFilter();
    });

    clearBtn.addEventListener("click", () => {
      clearSearch();
      input.focus();
    });
  }

  function setupQuickToggles() {
    const shotToggle = document.getElementById("filter-has-screenshots");
    if (shotToggle) {
      shotToggle.addEventListener("click", () => {
        state.filterHasScreenshots = !state.filterHasScreenshots;
        updateQuickTogglesUI();
        renderSidebar();
        renderActiveFilters();
        applyFilters();
      });
    }

    const activeToggle = document.getElementById("filter-hide-archived");
    if (activeToggle) {
      activeToggle.addEventListener("click", () => {
        state.filterHideArchived = !state.filterHideArchived;
        updateQuickTogglesUI();
        renderSidebar();
        renderActiveFilters();
        applyFilters();
      });
    }

    const favToggle = document.getElementById("filter-favorites");
    if (favToggle) {
      favToggle.addEventListener("click", () => {
        state.filterFavorites = !state.filterFavorites;
        updateQuickTogglesUI();
        renderSidebar();
        renderActiveFilters();
        applyFilters();
      });
    }
  }

  function setupViewSwitcher() {
    const gridBtn = document.getElementById("view-grid");
    const compactBtn = document.getElementById("view-compact");
    const gridEl = document.getElementById("app-grid");

    function setView(mode) {
      state.viewMode = mode;
      try {
        localStorage.setItem("app_view_mode", mode);
      } catch (e) { /* ignore */ }

      if (mode === "compact") {
        gridEl.classList.remove("view-grid");
        gridEl.classList.add("view-compact");
        gridBtn.classList.remove("active");
        gridBtn.setAttribute("aria-pressed", "false");
        compactBtn.classList.add("active");
        compactBtn.setAttribute("aria-pressed", "true");
      } else {
        gridEl.classList.remove("view-compact");
        gridEl.classList.add("view-grid");
        gridBtn.classList.add("active");
        gridBtn.setAttribute("aria-pressed", "true");
        compactBtn.classList.remove("active");
        compactBtn.setAttribute("aria-pressed", "false");
      }
    }

    gridBtn.addEventListener("click", () => setView("grid"));
    compactBtn.addEventListener("click", () => setView("compact"));

    // Initialize with persisted view mode
    setView(state.viewMode);
  }

  const sortMenu = { close() {}, isOpen: () => false, sync() {} };

  function setupSort() {
    const select = document.getElementById("sort-select");
    const menu = document.getElementById("sort-menu");
    const btn = document.getElementById("sort-menu-btn");
    const panel = document.getElementById("sort-panel");
    const valueEl = document.getElementById("sort-menu-value");
    const options = panel ? Array.from(panel.querySelectorAll(".sort-option")) : [];

    function syncSortUI() {
      if (select) select.value = state.sort;
      options.forEach((opt) => {
        const isSelected = opt.getAttribute("data-sort") === state.sort;
        opt.classList.toggle("active", isSelected);
        opt.setAttribute("aria-selected", String(isSelected));
        if (isSelected && valueEl) {
          const label = opt.querySelector(".sort-option-label");
          if (label) valueEl.textContent = label.textContent;
        }
      });
    }

    function open() {
      if (!panel || !btn) return;
      if (filterMenu.isOpen()) filterMenu.close(false);
      panel.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      const currentOpt = panel.querySelector(`.sort-option[data-sort="${state.sort}"]`) || options[0];
      if (currentOpt) currentOpt.focus();
    }

    function close(returnFocus) {
      if (!panel || !btn || panel.hidden) return;
      panel.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      if (returnFocus) btn.focus();
    }

    sortMenu.close = close;
    sortMenu.sync = syncSortUI;
    sortMenu.isOpen = () => Boolean(panel && !panel.hidden);

    syncSortUI();

    if (btn && panel && menu) {
      btn.addEventListener("click", () => (panel.hidden ? open() : close(false)));

      options.forEach((opt) => {
        opt.addEventListener("click", () => {
          const nextSort = opt.getAttribute("data-sort");
          if (nextSort && VALID_SORTS.has(nextSort)) {
            state.sort = nextSort;
            syncSortUI();
            close(true);
            applyFilters();
          }
        });
      });

      panel.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const idx = options.indexOf(document.activeElement);
          const nextIdx = e.key === "ArrowDown"
            ? (idx + 1) % options.length
            : (idx - 1 + options.length) % options.length;
          if (options[nextIdx]) options[nextIdx].focus();
        }
      });

      document.addEventListener("click", (e) => {
        if (!panel.hidden && !e.composedPath().includes(menu)) close(false);
      });
    }

    if (select) {
      select.addEventListener("change", () => {
        state.sort = select.value;
        syncSortUI();
        applyFilters();
      });
    }
  }

  function setupResetFilters() {
    document.getElementById("reset-filters").addEventListener("click", resetAllFilters);
  }

  function updateThemeIcon(theme) {
    const icon = document.getElementById("theme-icon");
    if (!icon) return;
    if (theme === "dark") {
      // Sun icon for switching to light mode
      icon.innerHTML = '<circle cx="12" cy="12" r="5"/><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/>';
    } else {
      // Moon icon for switching to dark mode
      icon.innerHTML = '<path d="M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 0 1-4.4 2.26 5.403 5.403 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z"/>';
    }
  }

  function setupTheme() {
    const toggle = document.getElementById("theme-toggle");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    let stored = null;
    try {
      stored = localStorage.getItem("theme");
    } catch (e) { /* storage unavailable */ }
    if (stored) document.documentElement.setAttribute("data-theme", stored);
    const initialTheme = stored || (prefersDark ? "dark" : "light");
    updateThemeIcon(initialTheme);

    toggle.addEventListener("click", () => {
      const sysDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const current = document.documentElement.getAttribute("data-theme") || (sysDark ? "dark" : "light");
      const next = current === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try {
        localStorage.setItem("theme", next);
      } catch (e) { /* storage unavailable */ }
      updateThemeIcon(next);
    });
  }

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }

  function setupScrollTop() {
    const btn = document.getElementById("scroll-top");
    window.addEventListener("scroll", () => {
      btn.hidden = window.scrollY < 400;
    }, { passive: true });
    btn.addEventListener("click", () => scrollToTop());
  }

  // ===== Modal Focus Management =====
  const FOCUSABLE_SELECTOR =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  const modalReturnFocus = new Map();

  function getFocusable(modal) {
    return Array.from(modal.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
      (el) => !el.closest("[hidden]") && el.getClientRects().length > 0
    );
  }

  // Show a dialog, move focus into it, and remember where focus was so it can be restored on close
  function showModal(modal, initialFocus) {
    if (!modalReturnFocus.has(modal)) modalReturnFocus.set(modal, document.activeElement);
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    const target = initialFocus || getFocusable(modal)[0];
    if (target) target.focus();
  }

  function anyModalOpen() {
    return ["detail-modal", "quicklook-modal", "submit-modal"].some((id) => {
      const el = document.getElementById(id);
      return el && !el.hidden;
    });
  }

  function hideModal(modal) {
    modal.hidden = true;
    if (!anyModalOpen()) document.body.style.overflow = "";
    const returnTo = modalReturnFocus.get(modal);
    modalReturnFocus.delete(modal);
    if (returnTo && returnTo !== document.body && document.contains(returnTo)) {
      returnTo.focus();
    }
  }

  // Keep Tab / Shift+Tab cycling inside the open dialog
  function trapFocus(modal, e) {
    const focusable = getFocusable(modal);
    if (focusable.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const inside = modal.contains(document.activeElement);
    if (e.shiftKey && (!inside || document.activeElement === first)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
      e.preventDefault();
      first.focus();
    }
  }

  // ===== QuickLook Lightbox Logic =====
  let quicklookLoadToken = 0;

  function openQuickLook(app, index = 0) {
    if (!app.screenshots || app.screenshots.length === 0) return;

    state.quicklookApp = app;
    state.quicklookIndex = index;
    pushOverlayEntry("quicklook");

    updateQuickLookView();
    showModal(document.getElementById("quicklook-modal"), document.getElementById("quicklook-close"));
  }

  function updateQuickLookView() {
    const app = state.quicklookApp;
    if (!app) return;

    const total = app.screenshots.length;
    const index = Math.max(0, Math.min(state.quicklookIndex, total - 1));
    state.quicklookIndex = index;

    const titleEl = document.getElementById("quicklook-title");
    const counterEl = document.getElementById("quicklook-counter");
    const appNameEl = document.getElementById("quicklook-app-name");
    const descEl = document.getElementById("quicklook-desc");
    const imgEl = document.getElementById("quicklook-img");
    const spinner = document.getElementById("quicklook-spinner");
    const prevBtn = document.getElementById("quicklook-prev");
    const nextBtn = document.getElementById("quicklook-next");
    const actionsEl = document.getElementById("quicklook-actions");
    const thumbsEl = document.getElementById("quicklook-thumbs");

    titleEl.textContent = app.title || "Preview";
    counterEl.textContent = `${index + 1} / ${total}`;
    const metaSuffix = [];
    if (typeof app._stars === "number") metaSuffix.push(`★ ${formatStars(app._stars)}`);
    if (app._license) metaSuffix.push(app._license);
    if (app._archived) metaSuffix.push("Archived");
    appNameEl.textContent = (app.title || "Untitled") + (metaSuffix.length ? `  (${metaSuffix.join(" · ")})` : "");
    descEl.textContent = app.short_description || "";

    // Prev / Next button visibility
    prevBtn.hidden = total <= 1;
    nextBtn.hidden = total <= 1;

    // Thumbnail strip for multi-screenshot apps
    if (thumbsEl) {
      thumbsEl.innerHTML = "";
      if (total > 1) {
        thumbsEl.hidden = false;
        app.screenshots.forEach((src, idx) => {
          const thumbBtn = document.createElement("button");
          thumbBtn.type = "button";
          thumbBtn.className = "quicklook-thumb-btn" + (idx === index ? " active" : "");
          thumbBtn.setAttribute("aria-label", `Screenshot ${idx + 1}`);
          const thumbImg = document.createElement("img");
          thumbImg.src = src;
          thumbImg.alt = "";
          thumbImg.loading = "lazy";
          thumbImg.referrerPolicy = "no-referrer";
          thumbBtn.appendChild(thumbImg);
          thumbBtn.addEventListener("click", () => {
            state.quicklookIndex = idx;
            updateQuickLookView();
            // The strip is rebuilt, so keep keyboard focus on the newly active thumbnail
            const activeThumb = thumbsEl.querySelector(".quicklook-thumb-btn.active");
            if (activeThumb) activeThumb.focus();
          });
          thumbsEl.appendChild(thumbBtn);
        });
      } else {
        thumbsEl.hidden = true;
      }
    }

    // Actions (Download Release, Share, Repo & Website links)
    actionsEl.innerHTML = "";
    const repoUrl = sanitizeUrl(app.repo_url);
    const siteUrl = sanitizeUrl(app.official_site);
    const storeUrl = sanitizeUrl(app.app_store_url);

    if (app._latestRelease && app._latestRelease.tag) {
      const releaseUrl = sanitizeUrl(app._latestRelease.url) || (repoUrl ? `${repoUrl.replace(/\/$/, "")}/releases/latest` : null);
      if (releaseUrl) {
        const dl = document.createElement("a");
        dl.href = releaseUrl;
        dl.target = "_blank";
        dl.rel = "noopener noreferrer";
        dl.className = "btn-download-release";
        const pubDate = app._latestRelease.published_at ? ` (${app._latestRelease.published_at.slice(0, 10)})` : "";
        dl.title = `Download latest release: ${app._latestRelease.tag}${pubDate}`;
        dl.innerHTML = `${downloadIconSvg()}<span>Download ${escapeHtml(formatReleaseTag(app._latestRelease.tag))}</span>`;
        actionsEl.appendChild(dl);
      }
    }

    const shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "quicklook-action-btn";
    shareBtn.innerHTML = `${shareIconSvg()}<span>Share</span>`;
    shareBtn.addEventListener("click", () => {
      copyTextToClipboard(buildAppShareUrl(app), `Copied link to ${app.title}`);
    });
    actionsEl.appendChild(shareBtn);

    if (repoUrl) {
      const a = document.createElement("a");
      a.href = repoUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.innerHTML = `${githubIconSvg()}<span>View Repository</span>`;
      actionsEl.appendChild(a);
    }
    if (siteUrl && siteUrl !== repoUrl) {
      const a = document.createElement("a");
      a.href = siteUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.innerHTML = `${globeIconSvg()}<span>Website</span>`;
      actionsEl.appendChild(a);
    }
    if (storeUrl) {
      const a = document.createElement("a");
      a.href = storeUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.innerHTML = `${appStoreIconSvg()}<span>App Store</span>`;
      actionsEl.appendChild(a);
    }

    // Load image. The token discards results from a screenshot the user already navigated away from.
    const loadToken = ++quicklookLoadToken;
    const errorEl = document.getElementById("quicklook-error");
    const errorLink = document.getElementById("quicklook-error-link");
    errorEl.hidden = true;
    imgEl.hidden = false;
    imgEl.referrerPolicy = "no-referrer";
    imgEl.alt = `${app.title || "App"} screenshot ${index + 1} of ${total}`;
    spinner.style.display = "block";
    imgEl.style.opacity = "0.2";

    const targetSrc = app.screenshots[index];
    const preload = new Image();
    preload.referrerPolicy = "no-referrer";
    preload.onload = () => {
      if (loadToken !== quicklookLoadToken) return;
      imgEl.src = targetSrc;
      imgEl.style.opacity = "1";
      spinner.style.display = "none";
    };
    preload.onerror = () => {
      if (loadToken !== quicklookLoadToken) return;
      spinner.style.display = "none";
      imgEl.hidden = true;
      imgEl.removeAttribute("src");
      errorLink.href = targetSrc;
      errorEl.hidden = false;
    };
    preload.src = targetSrc;
  }

  function closeQuickLook({ fromHistory = false } = {}) {
    quicklookLoadToken++;
    hideModal(document.getElementById("quicklook-modal"));
    state.quicklookApp = null;
    if (fromHistory) {
      forgetOverlayEntry("quicklook");
      syncUrlState();
    } else {
      leaveOverlayEntry("quicklook");
    }
  }

  function quickLookNext() {
    if (!state.quicklookApp || state.quicklookApp.screenshots.length <= 1) return;
    state.quicklookIndex = (state.quicklookIndex + 1) % state.quicklookApp.screenshots.length;
    updateQuickLookView();
  }

  function quickLookPrev() {
    if (!state.quicklookApp || state.quicklookApp.screenshots.length <= 1) return;
    state.quicklookIndex = (state.quicklookIndex - 1 + state.quicklookApp.screenshots.length) % state.quicklookApp.screenshots.length;
    updateQuickLookView();
  }

  function setupQuickLookModal() {
    const backdrop = document.getElementById("quicklook-backdrop");
    const closeBtn = document.getElementById("quicklook-close");
    const prevBtn = document.getElementById("quicklook-prev");
    const nextBtn = document.getElementById("quicklook-next");

    backdrop.addEventListener("click", closeQuickLook);
    closeBtn.addEventListener("click", closeQuickLook);
    prevBtn.addEventListener("click", quickLookPrev);
    nextBtn.addEventListener("click", quickLookNext);
  }

  // ===== App Details Panel =====
  const EDIT_APPS_URL = "https://github.com/serhii-londar/open-source-mac-os-apps/edit/master/applications.json";

  function openDetail(app, { fromHistory = false } = {}) {
    const modal = document.getElementById("detail-modal");
    const alreadyOpen = !modal.hidden;
    state.detailApp = app;
    state.detailIndex = 0;
    renderDetail();
    if (fromHistory) {
      overlayHistory.stack.push("detail"); // the entry already exists
    } else if (alreadyOpen) {
      syncUrlState();
    } else {
      pushOverlayEntry("detail");
    }
    if (!alreadyOpen) showModal(modal, document.getElementById("detail-close"));
    document.getElementById("detail-scroll").scrollTop = 0;
  }

  function closeDetail({ fromHistory = false } = {}) {
    hideModal(document.getElementById("detail-modal"));
    state.detailApp = null;
    if (fromHistory) {
      forgetOverlayEntry("detail");
      syncUrlState();
    } else {
      leaveOverlayEntry("detail");
    }
  }

  // Close the panel, apply a filter, and bring the results into view
  function closeDetailAnd(action) {
    closeDetail();
    action();
    scrollToTop();
  }

  function formatMonthYear(dateStr) {
    const ts = Date.parse(dateStr || "");
    if (Number.isNaN(ts)) return "";
    return new Date(ts).toLocaleDateString(undefined, { year: "numeric", month: "short" });
  }

  function detailSection(titleText) {
    const section = document.createElement("section");
    section.className = "detail-section";
    const heading = document.createElement("h3");
    heading.className = "detail-section-title";
    heading.textContent = titleText;
    section.appendChild(heading);
    return section;
  }

  function detailStat(value, label, extraClass) {
    const cell = document.createElement("div");
    cell.className = "detail-stat" + (extraClass ? ` ${extraClass}` : "");
    const top = document.createElement("div");
    top.className = "detail-stat-label";
    top.textContent = label;
    const main = document.createElement("div");
    main.className = "detail-stat-value";
    if (value instanceof Node) main.appendChild(value);
    else main.textContent = value;
    cell.append(top, main);
    return cell;
  }

  function detailInfoRow(label, value) {
    const row = document.createElement("div");
    row.className = "detail-info-row";
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    if (value instanceof Node) dd.appendChild(value);
    else dd.textContent = value;
    row.append(dt, dd);
    return row;
  }

  function renderDetail() {
    const app = state.detailApp;
    if (!app) return;
    const repoUrl = sanitizeUrl(app.repo_url);
    const siteUrl = sanitizeUrl(app.official_site);
    const storeUrl = sanitizeUrl(app.app_store_url);
    const title = app.title || "Untitled";
    const release = releaseInfo(app, repoUrl);

    // Hero: icon, name, categories, main actions
    document.getElementById("detail-icon").replaceChildren(buildAppIcon(app, "detail-app-icon"));
    document.getElementById("detail-title").textContent = title;
    const cats = document.getElementById("detail-cats");
    cats.replaceChildren();
    app._categoryList.forEach((catId) => {
      const cat = state.categoryById.get(catId) || { title: titleCase(catId), emoji: "" };
      const parent = cat.parent ? state.categoryById.get(cat.parent) : null;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "detail-cat";
      btn.textContent = `${cat.emoji ? cat.emoji + " " : ""}${parent ? parent.title + " › " : ""}${cat.title}`;
      btn.title = `Show all ${cat.title} apps`;
      btn.addEventListener("click", () => closeDetailAnd(() => selectCategory(catId)));
      cats.appendChild(btn);
    });
    const favBtn = document.getElementById("detail-fav");
    favBtn.setAttribute("data-app-key", app._key);
    favBtn.onclick = () => toggleFavorite(app);
    updateFavoritesUI();

    const cta = document.getElementById("detail-cta");
    cta.replaceChildren();
    if (release) {
      const dl = createLink(
        release.url,
        "detail-get",
        `${downloadIconSvg()}<span>Download${release.tag.length <= 10 ? ` ${escapeHtml(release.tag)}` : ""}</span>`,
        `Download ${title} ${release.tag}`
      );
      if (release.date) dl.title = `${release.tag} · released ${release.date}`;
      cta.appendChild(dl);
    } else if (repoUrl || siteUrl) {
      cta.appendChild(createLink(repoUrl || siteUrl, "detail-get", `${repoUrl ? githubIconSvg() : globeIconSvg()}<span>${repoUrl ? "View source" : "Visit website"}</span>`));
    } else if (storeUrl) {
      cta.appendChild(createLink(storeUrl, "detail-get", `${appStoreIconSvg()}<span>Get on App Store</span>`));
    }
    if (repoUrl && release) cta.appendChild(createLink(repoUrl, "detail-secondary", `${githubIconSvg()}<span>Source</span>`));
    if (siteUrl && siteUrl !== repoUrl) cta.appendChild(createLink(siteUrl, "detail-secondary", `${globeIconSvg()}<span>Website</span>`));
    if (storeUrl && (repoUrl || siteUrl)) cta.appendChild(createLink(storeUrl, "detail-secondary", `${appStoreIconSvg()}<span>App Store</span>`));
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "detail-secondary";
    copyBtn.innerHTML = `${shareIconSvg()}<span>Share</span>`;
    copyBtn.addEventListener("click", () => copyTextToClipboard(buildAppShareUrl(app), `Copied link to ${title}`));
    cta.appendChild(copyBtn);

    const body = document.getElementById("detail-body");
    body.replaceChildren();
    const side = document.getElementById("detail-side");
    side.replaceChildren();

    if (app._archived) {
      const notice = document.createElement("p");
      notice.className = "detail-notice";
      notice.textContent = "This repository has been archived by its owner and is no longer maintained.";
      body.appendChild(notice);
    }

    // Stat strip, like the ratings row of a store page
    const stats = document.createElement("div");
    stats.className = "detail-stats";
    if (typeof app._stars === "number") stats.appendChild(detailStat(formatStars(app._stars), "Stars", "is-stars"));
    if (typeof app._forks === "number") stats.appendChild(detailStat(formatStars(app._forks), "Forks"));
    if (app._license) stats.appendChild(detailStat(app._license, "License"));
    if (app._pushedAt) stats.appendChild(detailStat(formatRelativeDate(app._pushedAt), "Updated"));
    if (app._languages.length) {
      const lang = document.createElement("span");
      lang.className = "detail-stat-lang";
      lang.innerHTML = `${langDotHtml(app._languages[0])}${escapeHtml(languageMeta(app._languages[0]).label)}`;
      stats.appendChild(detailStat(lang, "Language"));
    }
    if (stats.children.length) body.appendChild(stats);

    // Screenshots: a scrolling strip, each opens the lightbox
    if (app._hasScreenshots) {
      const section = detailSection("Preview");
      const strip = document.createElement("div");
      strip.className = "detail-strip";
      strip.tabIndex = 0;
      strip.setAttribute("role", "group");
      strip.setAttribute("aria-label", `${title} screenshots`);
      app.screenshots.forEach((src, i) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "detail-shot";
        btn.setAttribute("aria-label", `Open screenshot ${i + 1} of ${app.screenshots.length} full size`);
        const img = document.createElement("img");
        img.referrerPolicy = "no-referrer";
        img.decoding = "async";
        img.loading = i < 2 ? "eager" : "lazy";
        img.alt = `${title} screenshot ${i + 1}`;
        img.onerror = () => {
          btn.remove();
          if (!strip.children.length) section.remove();
        };
        img.src = src;
        btn.appendChild(img);
        btn.addEventListener("click", () => openQuickLook(app, i));
        strip.appendChild(btn);
      });
      section.appendChild(strip);
      body.appendChild(section);
    }

    if (app.short_description) {
      const desc = document.createElement("p");
      desc.className = "detail-desc";
      desc.textContent = app.short_description.trim();
      body.appendChild(desc);
    }

    if (release) {
      const news = detailSection("What’s new");
      const row = document.createElement("a");
      row.className = "detail-release";
      row.href = release.url;
      row.target = "_blank";
      row.rel = "noopener noreferrer";
      const tag = document.createElement("strong");
      tag.textContent = release.tag;
      const when = document.createElement("span");
      when.textContent = release.date ? `${formatRelativeDate(release.date)} · ${release.date}` : "Latest release";
      const go = document.createElement("span");
      go.className = "detail-release-go";
      go.textContent = "Release notes ↗";
      row.append(tag, when, go);
      news.appendChild(row);
      const notes = document.createElement("div");
      notes.className = "detail-prose";
      notes.id = "detail-notes";
      notes.hidden = true;
      news.appendChild(notes);
      body.appendChild(news);
    }

    // README excerpt, filled in once GitHub answers
    const readmeSection = detailSection("About this project");
    readmeSection.id = "detail-readme-section";
    readmeSection.hidden = true;
    const readmeBody = document.createElement("div");
    readmeBody.className = "detail-prose";
    readmeBody.id = "detail-readme";
    readmeSection.appendChild(readmeBody);
    if (repoUrl) {
      const more = document.createElement("a");
      more.className = "detail-more-link";
      more.href = `${repoUrl.replace(/\/$/, "")}#readme`;
      more.target = "_blank";
      more.rel = "noopener noreferrer";
      more.textContent = "Read the full README on GitHub ↗";
      readmeSection.appendChild(more);
    }
    body.appendChild(readmeSection);

    // Information list
    const info = document.createElement("dl");
    info.className = "detail-info";
    if (app._languages.length) {
      const chips = document.createElement("div");
      chips.className = "detail-chips";
      app._languages.forEach((lang) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "detail-chip";
        chip.title = `Show all ${languageMeta(lang).label} apps`;
        chip.innerHTML = `${langDotHtml(lang)}${escapeHtml(languageMeta(lang).label)}`;
        chip.addEventListener("click", () =>
          closeDetailAnd(() => {
            if (!state.activeLanguages.has(lang)) toggleLanguageFilter(lang);
          })
        );
        chips.appendChild(chip);
      });
      info.appendChild(detailInfoRow(app._languages.length > 1 ? "Languages" : "Language", chips));
    }
    if (app._license) info.appendChild(detailInfoRow("License", app._license));
    if (typeof app._stars === "number") info.appendChild(detailInfoRow("Stars", app._stars.toLocaleString()));
    if (typeof app._forks === "number") info.appendChild(detailInfoRow("Forks", app._forks.toLocaleString()));
    if (app._pushedAt) info.appendChild(detailInfoRow("Last commit", `${formatRelativeDate(app._pushedAt)} · ${app._pushedAt.slice(0, 10)}`));
    if (app._createdAt) info.appendChild(detailInfoRow("Created", formatMonthYear(app._createdAt)));
    if (repoUrl) info.appendChild(detailInfoRow("Repository", extractRepoSlug(repoUrl) || repoUrl));
    const infoSection = detailSection("Information");
    if (info.children.length) {
      infoSection.appendChild(info);
    } else {
      const note = document.createElement("p");
      note.className = "detail-muted";
      note.textContent = "Repository statistics are available for GitHub projects only.";
      infoSection.appendChild(note);
    }
    side.appendChild(infoSection);

    if (app._topics.length) {
      const topicSection = detailSection("Topics");
      const chips = document.createElement("div");
      chips.className = "detail-chips";
      app._topics.forEach((topic) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "detail-chip topic";
        chip.title = `Search for “${topic}”`;
        chip.textContent = topic;
        chip.addEventListener("click", () => closeDetailAnd(() => setSearchQuery(topic)));
        chips.appendChild(chip);
      });
      topicSection.appendChild(chips);
      side.appendChild(topicSection);
    }

    const footer = document.createElement("p");
    footer.className = "detail-footer";
    footer.innerHTML = `Something out of date? <a href="${EDIT_APPS_URL}" target="_blank" rel="noopener noreferrer">Suggest an edit to applications.json</a>.`;
    side.appendChild(footer);

    renderRelated(app);
    loadRepoExtras(app);
  }


  // ===== Related apps =====
  function renderRelated(app) {
    const root = document.getElementById("detail-related");
    root.replaceChildren();
    const others = state.apps.filter((a) => a !== app && !a._archived);
    const byStars = (a, b) => (b._stars ?? -1) - (a._stars ?? -1);

    const sameCategory = others.filter((a) => a._categoryList.some((id) => app._categorySet.has(id))).sort(byStars).slice(0, 12);
    const shown = new Set(sameCategory);

    const topics = new Set(app._topics);
    const similar = topics.size
      ? others
          .filter((a) => !shown.has(a))
          .map((a) => ({
            a,
            score: a._topics.filter((t) => topics.has(t)).length * 2 + a._languages.filter((l) => app._languages.includes(l)).length,
            overlap: a._topics.some((t) => topics.has(t)),
          }))
          .filter((x) => x.overlap)
          .sort((x, y) => y.score - x.score || byStars(x.a, y.a))
          .slice(0, 12)
          .map((x) => x.a)
      : [];

    const addRow = (title, list) => {
      if (list.length < 2) return;
      const section = discoverSection(title, "", null, true);
      const row = document.createElement("div");
      row.className = "disc-row-scroll";
      list.forEach((a) => row.appendChild(buildShotCard(a, [primaryCategoryTitle(a), typeof a._stars === "number" ? `★ ${formatStars(a._stars)}` : ""].filter(Boolean).join(" · "))));
      section.appendChild(row);
      root.appendChild(section);
    };
    const cat = state.categoryById.get(app._categoryList[0]);
    addRow(cat ? `More in ${cat.title}` : "More apps like this", sameCategory);
    addRow("You might also like", similar);
  }

  // ===== README excerpt and release notes (fetched from GitHub when a page opens) =====
  const githubExtras = new Map();

  async function githubGet(url, accept) {
    const res = await fetch(url, { headers: { Accept: accept } });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return accept.includes("json") ? res.json() : res.text();
  }

  async function fetchGithubExtras(app) {
    const key = parseGitHubKey(app.repo_url);
    if (!key) return null;
    if (githubExtras.has(key)) return githubExtras.get(key);
    try {
      const cached = sessionStorage.getItem(`gh:${key}`);
      if (cached) {
        const data = JSON.parse(cached);
        githubExtras.set(key, data);
        return data;
      }
    } catch (e) { /* storage unavailable */ }

    const [readme, release] = await Promise.all([
      githubGet(`https://api.github.com/repos/${key}/readme`, "application/vnd.github.raw").catch(() => null),
      app._latestRelease ? githubGet(`https://api.github.com/repos/${key}/releases/latest`, "application/vnd.github+json").catch(() => null) : null,
    ]);
    const data = { readme: readme ? readme.slice(0, 12000) : "", notes: release && release.body ? String(release.body).slice(0, 4000) : "" };
    // Do not cache a total failure (rate limit, offline) so a later visit can retry
    if (readme || release) {
      githubExtras.set(key, data);
      try {
        sessionStorage.setItem(`gh:${key}`, JSON.stringify(data));
      } catch (e) { /* ignore */ }
    }
    return data;
  }

  // Small, safe Markdown subset built with DOM nodes (no HTML from GitHub is ever inserted)
  function appendInline(parent, text) {
    const clean = text.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/<[^>]+>/g, "");
    const re = /\[([^\]]+)\]\(([^)\s]+)[^)]*\)|`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__/g;
    let last = 0;
    let m;
    while ((m = re.exec(clean))) {
      if (m.index > last) parent.appendChild(document.createTextNode(clean.slice(last, m.index)));
      if (m[1]) {
        const href = sanitizeUrl(m[2]);
        if (href) {
          const a = document.createElement("a");
          a.href = href;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = m[1].replace(/[*_`]/g, "");
          parent.appendChild(a);
        } else {
          parent.appendChild(document.createTextNode(m[1]));
        }
      } else if (m[3]) {
        const code = document.createElement("code");
        code.textContent = m[3];
        parent.appendChild(code);
      } else {
        const strong = document.createElement("strong");
        strong.textContent = m[4] || m[5];
        parent.appendChild(strong);
      }
      last = re.lastIndex;
    }
    if (last < clean.length) parent.appendChild(document.createTextNode(clean.slice(last)));
  }

  function renderMarkdownInto(container, markdown, maxChars) {
    container.replaceChildren();
    const lines = String(markdown)
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.replace(/^\s*>\s?/, "")) // quotes and callouts read as plain text
      .filter((l) => !/^\s*\[!\w+\]\s*$/.test(l));
    const isBlockStart = (l) => /^\s*(#{1,6}\s|```|([-*+]|\d+\.)\s)/.test(l);
    let used = 0;
    let i = 0;
    while (i < lines.length && used < maxChars) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }
      if (/^\s*```/.test(line)) {
        const code = [];
        i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
        i++;
        const pre = document.createElement("pre");
        const c = document.createElement("code");
        c.textContent = code.slice(0, 12).join("\n");
        pre.appendChild(c);
        container.appendChild(pre);
        used += c.textContent.length;
        continue;
      }
      // Skip raw HTML, badges, images, rules and tables
      if (/^\s*</.test(line) || /^\s*(!\[|\[!\[)/.test(line) || /^\s*([-*_]\s*){3,}$/.test(line) || /^\s*\|/.test(line)) { i++; continue; }
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        i++;
        if (heading[1].length === 1 && used === 0) continue; // the project name is already the page title
        const h = document.createElement("h4");
        appendInline(h, heading[2].replace(/#+\s*$/, ""));
        if (h.textContent.trim()) {
          container.appendChild(h);
          used += h.textContent.length;
        }
        continue;
      }
      const listMatch = /^\s*([-*+]|\d+\.)\s+/.exec(line);
      if (listMatch) {
        const list = document.createElement(/\d/.test(listMatch[1]) ? "ol" : "ul");
        while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i]) && list.children.length < 8) {
          const li = document.createElement("li");
          appendInline(li, lines[i].replace(/^\s*([-*+]|\d+\.)\s+/, ""));
          list.appendChild(li);
          used += li.textContent.length;
          i++;
        }
        while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) i++;
        container.appendChild(list);
        continue;
      }
      const para = [];
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i]) && !/^\s*</.test(lines[i])) para.push(lines[i++].trim());
      if (!para.length) { i++; continue; }
      // Language switchers and link bars ("English · 简体中文 · ...") are navigation, not content
      if ((para.join(" ").match(/ [·|•] /g) || []).length >= 2) continue;
      const p = document.createElement("p");
      appendInline(p, para.join(" "));
      if (p.textContent.trim()) {
        container.appendChild(p);
        used += p.textContent.length;
      }
    }
  }

  async function loadRepoExtras(app) {
    let data = null;
    try {
      data = await fetchGithubExtras(app);
    } catch (e) {
      data = null;
    }
    if (!data || state.detailApp !== app) return;
    const notes = document.getElementById("detail-notes");
    if (notes && data.notes) {
      renderMarkdownInto(notes, data.notes, 700);
      notes.hidden = notes.children.length === 0;
    }
    const section = document.getElementById("detail-readme-section");
    const body = document.getElementById("detail-readme");
    if (section && body && data.readme) {
      renderMarkdownInto(body, data.readme, 1400);
      section.hidden = body.children.length === 0;
    }
  }

  function setSearchQuery(text) {
    const input = document.getElementById("search");
    input.value = text;
    state.query = text.trim().toLowerCase();
    document.getElementById("search-clear").hidden = state.query.length === 0;
    renderSidebar();
    renderActiveFilters();
    applyFilters();
  }

  function setupDetailPanel() {
    document.getElementById("detail-backdrop").addEventListener("click", closeDetail);
    document.getElementById("detail-close").addEventListener("click", closeDetail);
  }

  // ===== Discover home =====
  // Store-style landing page shown while no search, category, language or filter is active.
  // Featured picks rotate daily; the other rows are computed from the repo statistics.
  const DAY_MS = 86400000;

  function isDiscoverView() {
    return (
      !state.browseAll &&
      state.activeCategory === "all" &&
      state.activeLanguages.size === 0 &&
      !state.query &&
      state.sort === "stars-desc" &&
      !state.filterHasScreenshots &&
      !state.filterHideArchived &&
      !state.filterFavorites
    );
  }

  function dailySeed() {
    const d = new Date();
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  }

  // Deterministic shuffle (mulberry32), so a day's picks stay the same across reloads
  function seededShuffle(list, seed) {
    const out = list.slice();
    let t = seed >>> 0;
    const rand = () => {
      t = (t + 0x6d2b79f5) >>> 0;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function ageInDays(dateStr) {
    const ts = Date.parse(dateStr || "");
    return Number.isNaN(ts) ? Infinity : (Date.now() - ts) / DAY_MS;
  }

  function primaryCategoryTitle(app) {
    const cat = state.categoryById.get(app._categoryList[0]);
    return cat ? cat.title : "";
  }

  function goBrowse(sort) {
    state.browseAll = true;
    if (sort) state.sort = sort;
    sortMenu.sync();
    renderSidebar();
    renderActiveFilters();
    applyFilters();
    scrollToTop();
  }

  function goDiscover() {
    state.sort = "stars-desc";
    sortMenu.sync();
    resetAllFilters();
    scrollToTop();
  }

  // A tile opens the details panel; links and buttons inside it keep their own action
  function makeOpenable(el, app, labelEl) {
    el.addEventListener("click", (e) => {
      if (e.target.closest("a, button") && e.target.closest("a, button") !== labelEl) return;
      openDetail(app);
    });
    labelEl.addEventListener("click", (e) => {
      e.stopPropagation();
      openDetail(app);
    });
  }

  function titleButton(app, className) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = className;
    btn.textContent = app.title || "Untitled";
    btn.setAttribute("aria-haspopup", "dialog");
    return btn;
  }

  function getAction(app, className) {
    const repoUrl = sanitizeUrl(app.repo_url);
    const siteUrl = sanitizeUrl(app.official_site);
    const release = releaseInfo(app, repoUrl);
    if (release) return createLink(release.url, className, "Get", `Download ${app.title} ${release.tag}`);
    const target = repoUrl || siteUrl || sanitizeUrl(app.app_store_url);
    return target ? createLink(target, className, "View", `Open ${app.title}`) : null;
  }

  // Screenshot as an <img>, falling back to thumbnail → original → banner
  function discoverImage(media, app, className, eager) {
    const original = app.screenshots[0];
    const thumb = thumbnailFor(original);
    let usingThumb = Boolean(thumb);
    const img = document.createElement("img");
    img.className = className;
    img.loading = eager ? "eager" : "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.alt = "";
    img.onerror = () => {
      if (usingThumb) {
        usingThumb = false;
        img.src = original;
        return;
      }
      img.remove();
      media.classList.add("is-fallback");
      media.style.setProperty("--app-accent", avatarColor(app.title || "?"));
    };
    img.src = thumb || original;
    media.appendChild(img);
  }

  function buildHero(app, label) {
    const card = document.createElement("article");
    card.className = "hero-card";
    card.style.setProperty("--app-accent", avatarColor(app.title || "?"));
    const media = document.createElement("div");
    media.className = "hero-media";
    if (app._hasScreenshots) discoverImage(media, app, "hero-shot", true);
    else media.classList.add("is-fallback");
    card.appendChild(media);

    const copy = document.createElement("div");
    copy.className = "hero-copy";
    const eyebrow = document.createElement("div");
    eyebrow.className = "hero-eyebrow";
    eyebrow.textContent = [label, primaryCategoryTitle(app)].filter(Boolean).join(" · ");
    const head = document.createElement("div");
    head.className = "hero-head";
    head.appendChild(buildAppIcon(app, "hero-icon"));
    const title = titleButton(app, "hero-title");
    head.appendChild(title);
    const desc = document.createElement("p");
    desc.className = "hero-desc";
    desc.textContent = (app.short_description || "").trim();
    const actions = document.createElement("div");
    actions.className = "hero-actions";
    const get = getAction(app, "hero-get");
    if (get) actions.appendChild(get);
    if (typeof app._stars === "number") {
      const stars = document.createElement("span");
      stars.className = "hero-stars";
      stars.innerHTML = `${starIconSvg(true)} ${escapeHtml(formatStars(app._stars))}`;
      actions.appendChild(stars);
    }
    copy.append(eyebrow, head, desc, actions);
    card.appendChild(copy);
    makeOpenable(card, app, title);
    return card;
  }

  function buildShotCard(app, meta) {
    const card = document.createElement("article");
    card.className = "disc-card";
    const media = document.createElement("div");
    media.className = "disc-media";
    media.style.setProperty("--app-accent", avatarColor(app.title || "?"));
    if (app._hasScreenshots) discoverImage(media, app, "disc-shot");
    else media.classList.add("is-fallback");
    media.appendChild(buildAppIcon(app, "disc-fallback-icon")); // shown only when there is no usable screenshot
    card.appendChild(media);
    const row = document.createElement("div");
    row.className = "disc-row";
    row.appendChild(buildAppIcon(app, "disc-icon"));
    const text = document.createElement("div");
    text.className = "disc-text";
    const title = titleButton(app, "disc-title");
    const sub = document.createElement("div");
    sub.className = "disc-sub";
    sub.textContent = meta;
    text.append(title, sub);
    row.appendChild(text);
    const get = getAction(app, "get-pill");
    if (get) row.appendChild(get);
    card.appendChild(row);
    makeOpenable(card, app, title);
    return card;
  }

  function buildChartRow(app, rank, meta) {
    const row = document.createElement("article");
    row.className = "chart-row";
    const num = document.createElement("span");
    num.className = "chart-rank";
    num.textContent = rank == null ? "" : String(rank);
    if (rank == null) num.hidden = true;
    row.appendChild(num);
    row.appendChild(buildAppIcon(app, "chart-icon"));
    const text = document.createElement("div");
    text.className = "chart-text";
    const title = titleButton(app, "chart-title");
    const sub = document.createElement("div");
    sub.className = "chart-sub";
    sub.textContent = meta;
    text.append(title, sub);
    row.appendChild(text);
    const get = getAction(app, "get-pill");
    if (get) row.appendChild(get);
    makeOpenable(row, app, title);
    return row;
  }

  function discoverSection(title, subtitle, onSeeAll, scrollRow) {
    const section = document.createElement("section");
    section.className = "disc-section";
    const head = document.createElement("div");
    head.className = "disc-head";
    const text = document.createElement("div");
    const h2 = document.createElement("h2");
    h2.className = "disc-heading";
    h2.textContent = title;
    text.appendChild(h2);
    if (subtitle) {
      const p = document.createElement("p");
      p.className = "disc-subheading";
      p.textContent = subtitle;
      text.appendChild(p);
    }
    head.appendChild(text);
    const tools = document.createElement("div");
    tools.className = "disc-tools";
    if (onSeeAll) {
      const see = document.createElement("button");
      see.type = "button";
      see.className = "disc-see-all";
      see.textContent = "See all";
      see.addEventListener("click", onSeeAll);
      tools.appendChild(see);
    }
    if (scrollRow) {
      ["prev", "next"].forEach((dir) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "disc-arrow";
        b.setAttribute("aria-label", dir === "prev" ? `Scroll ${title} back` : `Scroll ${title} forward`);
        b.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="${dir === "prev" ? "10 3 5 8 10 13" : "6 3 11 8 6 13"}"/></svg>`;
        b.addEventListener("click", () => {
          const row = section.querySelector(".disc-row-scroll, .hero-row");
          if (row) row.scrollBy({ left: (dir === "prev" ? -1 : 1) * row.clientWidth * 0.8, behavior: prefersReducedMotion() ? "auto" : "smooth" });
        });
        tools.appendChild(b);
      });
    }
    head.appendChild(tools);
    section.appendChild(head);
    return section;
  }

  function renderDiscover() {
    const root = document.getElementById("discover");
    if (!root || state.discoverBuilt || !state.apps.length) return;
    state.discoverBuilt = true;

    const seed = dailySeed();
    const live = state.apps.filter((a) => !a._archived);
    const picked = new Set();
    const take = (list, n) => {
      const out = [];
      for (const app of list) {
        if (out.length >= n) break;
        out.push(app);
      }
      return out;
    };
    const fragment = document.createDocumentFragment();

    // Featured: well-known apps with screenshots, a new selection every day
    const featured = take(
      seededShuffle(live.filter((a) => a._hasScreenshots && (a._stars || 0) >= 1500 && (a._pushedAt ? ageInDays(a._pushedAt) < 400 : true)), seed),
      6
    );
    featured.forEach((a) => picked.add(a));
    if (featured.length) {
      const heroSection = document.createElement("section");
      heroSection.className = "disc-section disc-hero-section";
      const heroHead = document.createElement("div");
      heroHead.className = "disc-head";
      heroHead.innerHTML = '<div><h2 class="disc-heading">Featured</h2><p class="disc-subheading">Hand-picked by the day. Come back tomorrow for new picks.</p></div>';
      heroSection.appendChild(heroHead);
      const row = document.createElement("div");
      row.className = "hero-row";
      row.tabIndex = 0;
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", "Featured apps");
      featured.forEach((app) => row.appendChild(buildHero(app, "Featured")));
      heroSection.appendChild(row);
      fragment.appendChild(heroSection);
    }

    // Top rated: most starred, laid out in ranked columns like a store chart
    const top = take(live.slice().sort((a, b) => (b._stars ?? -1) - (a._stars ?? -1)), 12);
    const topSection = discoverSection("Top Rated", "The most starred apps on GitHub.", () => goBrowse("stars-desc"));
    const chart = document.createElement("div");
    chart.className = "chart-grid";
    top.forEach((app, i) => chart.appendChild(buildChartRow(app, i + 1, [primaryCategoryTitle(app), `★ ${formatStars(app._stars)}`].filter(Boolean).join(" · "))));
    topSection.appendChild(chart);
    fragment.appendChild(topSection);

    // New & noteworthy: repositories created in the last year that already have traction
    const fresh = take(
      live
        .filter((a) => a._createdAt && ageInDays(a._createdAt) <= 365 && (a._stars || 0) >= 50)
        .sort((a, b) => (b._stars ?? -1) - (a._stars ?? -1)),
      12
    );
    if (fresh.length >= 3) {
      const section = discoverSection("New & Noteworthy", "Fresh projects from the last year that are already gaining stars.", () => goBrowse("created-desc"), true);
      const row = document.createElement("div");
      row.className = "disc-row-scroll";
      fresh.forEach((app) => row.appendChild(buildShotCard(app, `${primaryCategoryTitle(app)} · ★ ${formatStars(app._stars)} · ${formatRelativeDate(app._createdAt)}`.replace(/^ · /, ""))));
      section.appendChild(row);
      fragment.appendChild(section);
    }

    // Just released: newest tagged releases of popular apps
    const released = take(
      live
        .filter((a) => a._latestRelease && a._latestRelease.published_at && ageInDays(a._latestRelease.published_at) <= 60 && (a._stars || 0) >= 300)
        .sort((a, b) => b._latestRelease.published_at.localeCompare(a._latestRelease.published_at)),
      12
    );
    if (released.length >= 3) {
      const section = discoverSection("Just Released", "Popular apps with a new version in the last two months.", () => goBrowse("updated-desc"));
      const grid = document.createElement("div");
      grid.className = "chart-grid";
      released.forEach((app) => grid.appendChild(buildChartRow(app, null, `${formatReleaseTag(app._latestRelease.tag)} · ${formatRelativeDate(app._latestRelease.published_at)}`)));
      section.appendChild(grid);
      fragment.appendChild(section);
    }

    // Hidden gems: smaller projects with screenshots, reshuffled daily
    const gems = take(
      seededShuffle(
        live.filter((a) => !picked.has(a) && a._hasScreenshots && (a._stars || 0) >= 50 && (a._stars || 0) < 1500 && (a._pushedAt ? ageInDays(a._pushedAt) < 365 : false)),
        seed + 7
      ),
      10
    );
    if (gems.length >= 3) {
      const section = discoverSection("Hidden Gems", "Smaller, actively maintained apps worth a look.", null, true);
      const row = document.createElement("div");
      row.className = "disc-row-scroll";
      gems.forEach((app) => row.appendChild(buildShotCard(app, [primaryCategoryTitle(app), `★ ${formatStars(app._stars)}`].filter(Boolean).join(" · "))));
      section.appendChild(row);
      fragment.appendChild(section);
    }

    // Categories
    const roots = state.categories
      .filter((c) => !c.parent)
      .map((c) => ({ cat: c, count: state.apps.filter((a) => a._categorySet.has(c.id) || (state.childrenByParent.get(c.id) || []).some((ch) => a._categorySet.has(ch.id))).length }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
    const catSection = discoverSection("Browse by Category", "", () => goBrowse());
    const catGrid = document.createElement("div");
    catGrid.className = "cat-tiles";
    roots.forEach(({ cat, count }) => {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "cat-tile";
      tile.innerHTML = `<span class="cat-tile-emoji" aria-hidden="true">${escapeHtml(cat.emoji || "📦")}</span><span class="cat-tile-name">${escapeHtml(cat.title)}</span><span class="cat-tile-count">${count} apps</span>`;
      tile.addEventListener("click", () => {
        selectCategory(cat.id);
        scrollToTop();
      });
      catGrid.appendChild(tile);
    });
    catSection.appendChild(catGrid);
    fragment.appendChild(catSection);

    const all = document.createElement("div");
    all.className = "disc-all";
    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = "btn-primary";
    allBtn.textContent = `Browse all ${state.apps.length} apps`;
    allBtn.addEventListener("click", () => goBrowse());
    all.appendChild(allBtn);
    fragment.appendChild(all);

    root.replaceChildren(fragment);
  }

  function toggleDiscoverUI(discover) {
    const root = document.getElementById("discover");
    if (root) root.hidden = !discover;
    const toolbar = document.querySelector(".toolbar");
    const sentinel = document.getElementById("scroll-sentinel");
    const loadMoreWrap = document.querySelector(".load-more-wrap");
    [toolbar, sentinel, loadMoreWrap].forEach((el) => {
      if (el) el.hidden = discover;
    });
    if (discover) {
      document.getElementById("app-grid").hidden = true;
      document.getElementById("empty-state").hidden = true;
      if (state.observer) state.observer.disconnect();
    }
  }

  // ===== Submit an App Modal Logic =====
  // Language keys as stored in applications.json (mirrors canonicalLanguageKey in .github/main.swift)
  const STORED_LANGUAGE_KEYS = { "c++": "cpp", "objective-c": "objective_c", "c#": "c_sharp", "coffeescript": "coffee_script" };

  function storedLanguageKey(raw) {
    const normalized = normalizeLanguage(raw);
    return STORED_LANGUAGE_KEYS[normalized] || normalized;
  }

  function comparableRepoUrl(url) {
    return String(url || "")
      .trim()
      .toLowerCase()
      .replace(/^http:\/\//, "https://")
      .replace(/^https:\/\/www\./, "https://")
      .replace(/(\.git)?\/*$/, "");
  }

  function splitList(value) {
    return String(value || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  // Clickable suggestions under a comma-separated input; they complete the word being typed
  function setupSuggestions(input, container, getOptions) {
    function currentToken() {
      const parts = input.value.split(",");
      return parts[parts.length - 1].trim().toLowerCase();
    }

    function render() {
      const token = currentToken();
      const taken = new Set(splitList(input.value).map((s) => s.toLowerCase()));
      const options = getOptions()
        .filter((o) => !taken.has(o.value))
        .filter((o) => !token || o.value.includes(token) || o.label.toLowerCase().includes(token))
        .slice(0, 8);
      container.replaceChildren(
        ...options.map((o) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "submit-suggestion";
          btn.innerHTML = o.html;
          btn.setAttribute("aria-label", `Add ${o.label}`);
          btn.addEventListener("click", () => {
            const parts = input.value.split(",");
            parts[parts.length - 1] = (parts.length > 1 ? " " : "") + o.value;
            input.value = `${parts.join(",")}, `;
            input.focus();
            input.dispatchEvent(new Event("input", { bubbles: true }));
          });
          return btn;
        })
      );
      container.hidden = options.length === 0;
    }

    input.addEventListener("input", render);
    input.addEventListener("focus", render);
    return render;
  }

  function setupSubmitModal() {
    const modal = document.getElementById("submit-modal");
    const openBtn = document.getElementById("open-submit-modal");
    if (!modal || !openBtn) return;

    const backdrop = document.getElementById("submit-backdrop");
    const closeBtn = document.getElementById("submit-close");
    const copyBtn = document.getElementById("copy-submit-json");
    const outputEl = document.getElementById("submit-json-output");
    const issuesEl = document.getElementById("submit-issues");
    const field = (id) => document.getElementById(id);

    const fields = ["sub-title", "sub-repo", "sub-categories", "sub-languages", "sub-desc", "sub-icon", "sub-site", "sub-appstore", "sub-screenshots"];
    const touched = new Set();
    let attemptedCopy = false;

    function readForm() {
      return {
        title: field("sub-title").value.trim(),
        repo: field("sub-repo").value.trim(),
        desc: field("sub-desc").value.trim(),
        categories: splitList(field("sub-categories").value).map(slugify),
        languages: splitList(field("sub-languages").value).map(storedLanguageKey),
        icon: field("sub-icon").value.trim(),
        site: field("sub-site").value.trim(),
        appStore: field("sub-appstore").value.trim(),
        screenshots: splitList(field("sub-screenshots").value),
      };
    }

    // Each issue names its field, so it only shows once that field was edited (or Copy was pressed)
    function validate(form) {
      const issues = [];
      const add = (fieldId, level, text) => issues.push({ field: fieldId, level, text });

      if (!form.title) add("sub-title", "error", "Add the app name.");

      if (!form.repo) {
        add("sub-repo", "error", "Add the repository URL.");
      } else if (!sanitizeUrl(form.repo)) {
        add("sub-repo", "error", "The repository URL must be a full https:// address.");
      } else {
        const existing = state.apps.find((a) => comparableRepoUrl(a.repo_url) === comparableRepoUrl(form.repo));
        if (existing) add("sub-repo", "error", `This repository is already listed as “${existing.title}”.`);
      }

      if (!form.desc) add("sub-desc", "error", "Add a short description.");
      else if (form.desc.length > 200) add("sub-desc", "warning", `The description is ${form.desc.length} characters. Keep it to one short sentence.`);

      if (!form.categories.length) add("sub-categories", "error", "Add at least one category.");
      form.categories
        .filter((id) => !state.categoryById.has(id))
        .forEach((id) => add("sub-categories", "warning", `“${id}” would be a new category. Check the spelling or pick a suggestion.`));

      if (!form.languages.length) add("sub-languages", "error", "Add at least one language.");
      const knownLanguages = new Set(state.apps.flatMap((a) => (a.languages || []).map(storedLanguageKey)));
      form.languages
        .filter((lang) => !knownLanguages.has(lang) && !LANG_META[normalizeLanguage(lang)])
        .forEach((lang) => add("sub-languages", "warning", `No listed app uses “${lang}” yet. Check the spelling.`));

      const checkImage = (url, fieldId, label) => {
        if (!sanitizeUrl(url)) {
          add(fieldId, "error", `${label} must be a full https:// address.`);
          return;
        }
        if (VIDEO_EXT_RE.test(url)) add(fieldId, "error", `${label} is a video. Use a PNG, JPG, GIF or WebP image.`);
        if (/^http:\/\//i.test(url)) add(fieldId, "warning", `${label} uses http://. Use https:// so the image loads on the site.`);
        if (/^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/]+\/blob\//i.test(url)) {
          add(fieldId, "warning", `${label} is a GitHub page link. It will be converted to its raw.githubusercontent.com address.`);
        }
      };
      if (form.icon) checkImage(form.icon, "sub-icon", "The icon URL");
      form.screenshots.forEach((url, i) => checkImage(url, "sub-screenshots", `Screenshot ${i + 1}`));
      if (form.site && !sanitizeUrl(form.site)) add("sub-site", "error", "The website must be a full https:// address.");
      if (form.appStore) {
        if (!sanitizeUrl(form.appStore)) add("sub-appstore", "error", "The App Store link must be a full https:// address.");
        else if (!/^https:\/\/(apps|itunes)\.apple\.com\//i.test(form.appStore)) add("sub-appstore", "warning", "This does not look like an apps.apple.com link. Use the official website field for other sites.");
      }

      return issues;
    }

    // Same keys and order as entries in applications.json
    function buildEntry(form) {
      const entry = {
        app_store_url: form.appStore,
        categories: form.categories,
        icon_url: form.icon,
        languages: form.languages,
        official_site: form.site,
        repo_url: form.repo,
        screenshots: form.screenshots,
        short_description: form.desc,
        title: form.title,
      };
      if (!entry.app_store_url) delete entry.app_store_url;
      return entry;
    }

    function render() {
      const form = readForm();
      outputEl.textContent = JSON.stringify(buildEntry(form), null, 2);

      const issues = validate(form);
      const visible = issues.filter((issue) => attemptedCopy || touched.has(issue.field));
      issuesEl.replaceChildren(
        ...visible.map((issue) => {
          const li = document.createElement("li");
          li.className = `submit-issue ${issue.level}`;
          li.textContent = issue.text;
          return li;
        })
      );
      issuesEl.hidden = visible.length === 0;
      fields.forEach((id) => {
        const invalid = visible.some((issue) => issue.field === id && issue.level === "error");
        if (invalid) field(id).setAttribute("aria-invalid", "true");
        else field(id).removeAttribute("aria-invalid");
      });
      return issues;
    }

    const categoryOptions = () => {
      const counts = new Map();
      state.apps.forEach((app) => app._categoryList.forEach((id) => counts.set(id, (counts.get(id) || 0) + 1)));
      return state.categories
        .slice()
        .sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0))
        .map((cat) => {
          const parent = cat.parent ? state.categoryById.get(cat.parent) : null;
          const label = `${parent ? parent.title + " › " : ""}${cat.title}`;
          return { value: cat.id, label, html: `${cat.emoji ? `<span aria-hidden="true">${escapeHtml(cat.emoji)}</span> ` : ""}${escapeHtml(label)}` };
        });
    };
    const languageOptions = () => {
      const counts = new Map();
      state.apps.forEach((app) => (app.languages || []).forEach((raw) => {
        const key = storedLanguageKey(raw);
        counts.set(key, (counts.get(key) || 0) + 1);
      }));
      return Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([key]) => {
          const display = normalizeLanguage(key);
          const label = languageMeta(display).label;
          return { value: key, label, html: `${langDotHtml(display)}${escapeHtml(label)}` };
        });
    };
    const renderCategorySuggestions = setupSuggestions(field("sub-categories"), field("sub-categories-suggestions"), categoryOptions);
    const renderLanguageSuggestions = setupSuggestions(field("sub-languages"), field("sub-languages-suggestions"), languageOptions);

    function openSubmit() {
      render();
      renderCategorySuggestions();
      renderLanguageSuggestions();
      showModal(modal, field("sub-title"));
    }

    function closeSubmit() {
      hideModal(modal);
    }

    openBtn.addEventListener("click", openSubmit);
    backdrop.addEventListener("click", closeSubmit);
    closeBtn.addEventListener("click", closeSubmit);

    fields.forEach((id) => {
      const el = field(id);
      el.addEventListener("input", render);
      el.addEventListener("blur", () => {
        if (el.value.trim()) touched.add(id);
        render();
      });
    });

    copyBtn.addEventListener("click", () => {
      attemptedCopy = true;
      const errors = render().filter((issue) => issue.level === "error");
      if (errors.length) {
        field(errors[0].field).focus();
        showToast("Fix the highlighted fields first");
        return;
      }
      copyTextToClipboard(outputEl.textContent, "Copied application JSON to clipboard");
    });
  }

  // ===== Analytics consent =====
  // Firebase Analytics (Google Analytics) sets cookies, so it is loaded only after the visitor allows it.
  const CONSENT_KEY = "analytics_consent";

  function readConsent() {
    try {
      return localStorage.getItem(CONSENT_KEY);
    } catch (e) {
      return null;
    }
  }

  function writeConsent(value) {
    try {
      localStorage.setItem(CONSENT_KEY, value);
    } catch (e) { /* storage unavailable: the choice lasts for this visit */ }
  }

  // The loader in index.html is a module script, so it may run after this file
  function callAnalytics(fnName) {
    if (typeof window[fnName] === "function") window[fnName]();
    else window.addEventListener("analytics-loader-ready", () => window[fnName](), { once: true });
  }

  function setupConsent() {
    const banner = document.getElementById("consent-banner");
    if (!banner) return;
    let consent = readConsent();
    // Global Privacy Control counts as a refusal
    if (!consent && navigator.globalPrivacyControl === true) consent = "denied";
    if (consent === "granted") callAnalytics("startAnalytics");
    banner.hidden = Boolean(consent);

    document.getElementById("consent-allow").addEventListener("click", () => {
      writeConsent("granted");
      banner.hidden = true;
      callAnalytics("startAnalytics");
    });
    document.getElementById("consent-decline").addEventListener("click", () => {
      writeConsent("denied");
      banner.hidden = true;
      callAnalytics("stopAnalytics");
    });
    document.getElementById("consent-settings").addEventListener("click", () => {
      banner.hidden = false;
      document.getElementById("consent-decline").focus();
    });
  }

  function formatLongDate(dateStr) {
    const ts = Date.parse(dateStr || "");
    if (Number.isNaN(ts)) return "";
    return new Date(ts).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  function renderDataUpdated(listDate, statsDate) {
    const el = document.getElementById("data-updated");
    if (!el) return;
    const parts = [];
    if (formatLongDate(listDate)) parts.push(`App list updated ${formatLongDate(listDate)}`);
    if (formatLongDate(statsDate)) parts.push(`GitHub stats from ${formatLongDate(statsDate)}`);
    el.textContent = parts.join(" · ");
    el.hidden = parts.length === 0;
  }

  function handleDeepLinkedApp() {
    if (!state.pendingAppSlug) return;
    const slug = state.pendingAppSlug;
    state.pendingAppSlug = null;

    const target = state.apps.find((a) => a._slug === slug || a._titleLower === slug);
    if (!target) return;
    // Record the list as the entry below the panel, so Back closes the panel instead of leaving the site
    syncUrlState();
    openDetail(target);
  }

  function setupKeyboardShortcuts() {
    const input = document.getElementById("search");
    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      const isTyping = tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable;

      // When Submit Modal is active
      const submitModal = document.getElementById("submit-modal");
      if (submitModal && !submitModal.hidden) {
        if (e.key === "Escape") {
          e.preventDefault();
          hideModal(submitModal);
        } else if (e.key === "Tab") {
          trapFocus(submitModal, e);
        }
        return;
      }

      // When QuickLook is active
      const modal = document.getElementById("quicklook-modal");
      if (modal && !modal.hidden) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeQuickLook();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          quickLookNext();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          quickLookPrev();
        } else if (e.key === "Tab") {
          trapFocus(modal, e);
        }
        return;
      }

      // When the details panel is open
      const detailModal = document.getElementById("detail-modal");
      if (detailModal && !detailModal.hidden) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeDetail();
        } else if (e.key === "Tab") {
          trapFocus(detailModal, e);
        }
        return;
      }

      if (filterMenu.isOpen() && e.key === "Escape") {
        e.preventDefault();
        filterMenu.close(true);
        return;
      }

      if (sortMenu.isOpen() && e.key === "Escape") {
        e.preventDefault();
        sortMenu.close(true);
        return;
      }

      if (e.key === "/" && !isTyping) {
        e.preventDefault();
        input.focus();
      } else if (e.key === "Escape" && e.target === input) {
        clearSearch();
        input.blur();
      }
    });
  }

  async function init() {
    loadPersistedPreferences();
    loadStateFromUrl();
    setupTheme();
    setupViewSwitcher();
    setupSearch();
    setupQuickToggles();
    setupResetFilters();
    setupScrollTop();
    setupSort();
    setupQuickLookModal();
    setupDetailPanel();
    setupOverlayHistory();
    setupSubmitModal();
    setupConsent();
    setupFilterMenu();
    setupLoadMore();
    setupKeyboardShortcuts();

    try {
      await loadData();
      updateQuickTogglesUI();
      renderStats();
      updateFavoritesUI();
      renderSidebar();
      renderLanguageFilter();
      renderActiveFilters();
      applyFilters();
      handleDeepLinkedApp();
    } catch (err) {
      console.error(err);
      document.getElementById("loading").innerHTML =
        "<p>Sorry, applications could not be loaded right now. Please try again later.</p>";
      return;
    }
    document.getElementById("loading").hidden = true;
  }

  init();
})();
