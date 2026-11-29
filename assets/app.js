/* ===== Awesome macOS Open Source Apps — Redesigned Application Logic ===== */
(function () {
  "use strict";

  const PAGE_SIZE = 24;
  const VALID_SORTS = new Set([
    "stars-desc",
    "forks-desc",
    "updated-desc",
    "created-desc",
    "recently-added",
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
    langExpanded: false,

    // Infinite scroll & rendering
    filteredApps: [],
    renderedCount: 0,
    observer: null,

    // QuickLook Lightbox
    quicklookApp: null,
    quicklookIndex: 0,
    pendingAppSlug: null,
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

  const LANG_META = {
    "swift": { label: "Swift", icon: "icons/swift-64.png" },
    "objective-c": { label: "Objective-C", icon: "icons/objective-c-64.png" },
    "javascript": { label: "JavaScript", icon: "icons/javascript-64.png" },
    "typescript": { label: "TypeScript", icon: "icons/typescript-64.png" },
    "c++": { label: "C++", icon: "icons/cpp-64.png" },
    "c": { label: "C", icon: "icons/c-64.png" },
    "c#": { label: "C#", icon: "icons/csharp-64.png" },
    "python": { label: "Python", icon: "icons/python-64.png" },
    "rust": { label: "Rust", icon: "icons/rust-64.png" },
    "css": { label: "CSS", icon: "icons/css-64.png" },
    "java": { label: "Java", icon: "icons/java-64.png" },
    "shell": { label: "Shell", icon: "icons/shell-64.png" },
    "go": { label: "Go", icon: "icons/golang-64.png" },
    "lua": { label: "Lua", icon: "icons/Lua-64.png" },
    "ruby": { label: "Ruby", icon: "icons/ruby-64.png" },
    "haskell": { label: "Haskell", icon: "icons/haskell-64.png" },
    "elm": { label: "Elm", icon: "icons/elm-64.png" },
    "clojure": { label: "Clojure", icon: "icons/clojure-64.png" },
    "coffeescript": { label: "CoffeeScript", icon: "icons/coffeescript-64.png" },
    "metal": { label: "Metal", icon: "icons/metal-64.png" },
    "applescript": { label: "AppleScript", icon: "icons/applescript-64.png" },
    "vim script": { label: "Vim Script", icon: "icons/Vim%20script_icon.png" },
    "html": { label: "HTML", icon: null },
  };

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
    return LANG_META[normalized] || { label: titleCase(normalized), icon: null };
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

    const appParam = params.get("app");
    if (appParam) {
      state.pendingAppSlug = appParam.trim().toLowerCase();
    }
  }

  function syncUrlState() {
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
    if (state.quicklookApp) {
      params.set("app", state.quicklookApp._slug);
    }

    const qs = params.toString();
    const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    try {
      window.history.replaceState(null, "", newUrl);
    } catch (e) {
      /* ignore history errors in restricted contexts */
    }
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
    document.querySelectorAll(".fav-btn").forEach((btn) => {
      const key = btn.getAttribute("data-app-key");
      const isFav = state.favorites.has(key);
      btn.classList.toggle("is-fav", isFav);
      btn.innerHTML = isFav
        ? `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`
        : `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
      btn.setAttribute("title", isFav ? "Remove from Favorites" : "Add to Favorites");
      btn.setAttribute("aria-label", isFav ? "Remove from Favorites" : "Add to Favorites");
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
    const years = Math.floor(days / 365);
    return `${years}y ago`;
  }

  async function loadData() {
    const [categoriesData, applicationsData, repoStatsData] = await Promise.all([
      fetchJson("categories.json"),
      fetchJson("applications.json"),
      fetchJson("repo-stats.json").catch(() => ({ repos: {} })),
    ]);

    const repoStats = (repoStatsData && repoStatsData.repos) || {};
    state.categories = categoriesData.categories || [];
    state.apps = applicationsData.applications || [];

    // Pre-calculate clean metadata and search index for high-speed filtering
    const slugCounts = new Map();
    state.apps.forEach((app, index) => {
      app._index = index;
      app._categoryList = (app.categories || []).map(slugify);
      app._categorySet = new Set(app._categoryList);
      app._languages = (app.languages || []).map(normalizeLanguage);
      app._hasScreenshots = Boolean(app.screenshots && app.screenshots.length > 0);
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

    state.categories.forEach((cat) => {
      state.categoryById.set(cat.id.toLowerCase(), cat);
      if (cat.parent) {
        const list = state.childrenByParent.get(cat.parent) || [];
        list.push(cat);
        state.childrenByParent.set(cat.parent, list);
      }
    });

    // Discover category slugs used by apps but missing from categories.json
    const knownIds = new Set(state.categoryById.keys());
    const discovered = new Map();
    state.apps.forEach((app) => {
      (app.categories || []).forEach((raw) => {
        const id = slugify(raw);
        if (!knownIds.has(id) && !discovered.has(id)) {
          discovered.set(id, { id, title: titleCase(raw), description: "" });
        }
      });
    });
    discovered.forEach((cat) => {
      state.categories.push(cat);
      state.categoryById.set(cat.id, cat);
      knownIds.add(cat.id);
    });

    // Validate URL category after loading categories
    if (state.activeCategory !== "all" && !state.categoryById.has(state.activeCategory)) {
      state.activeCategory = "all";
    }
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
    const withShots = state.apps.filter((a) => a._hasScreenshots).length;
    const shotStat = document.getElementById("stat-screenshots");
    if (shotStat) shotStat.textContent = withShots;

    const rootCategoryCount = state.categories.filter((c) => !c.parent).length +
      state.categories.filter((c) => c.parent).length;
    document.getElementById("stat-categories").textContent = rootCategoryCount;

    const langSet = new Set();
    state.apps.forEach((app) => app._languages.forEach((l) => langSet.add(l)));
    document.getElementById("stat-languages").textContent = langSet.size;
  }

  function renderSidebar() {
    const nav = document.getElementById("category-nav");
    nav.innerHTML = "";

    const allCount = state.apps.filter(matchesNonCategoryFilters).length;
    const allBtn = document.createElement("button");
    allBtn.className = "cat-item" + (state.activeCategory === "all" ? " active" : "");
    allBtn.setAttribute("aria-pressed", String(state.activeCategory === "all"));
    allBtn.innerHTML = `<span>All Apps</span><span class="count">${allCount}</span>`;
    allBtn.addEventListener("click", () => selectCategory("all"));
    nav.appendChild(allBtn);

    const roots = state.categories
      .filter((c) => !c.parent)
      .sort((a, b) => a.title.localeCompare(b.title));

    roots.forEach((cat) => {
      nav.appendChild(makeCategoryButton(cat, false));
      const children = (state.childrenByParent.get(cat.id) || [])
        .slice()
        .sort((a, b) => a.title.localeCompare(b.title));
      children.forEach((child) => nav.appendChild(makeCategoryButton(child, true)));
    });
  }

  function makeCategoryButton(cat, isChild) {
    const btn = document.createElement("button");
    const count = categoryCount(cat.id);
    btn.className =
      "cat-item" +
      (isChild ? " child" : "") +
      (state.activeCategory === cat.id ? " active" : "") +
      (count === 0 ? " empty-cat" : "");
    btn.setAttribute("aria-pressed", String(state.activeCategory === cat.id));
    btn.innerHTML = `<span>${escapeHtml(cat.title)}</span><span class="count">${count}</span>`;
    btn.addEventListener("click", () => selectCategory(cat.id));
    return btn;
  }

  function selectCategory(id) {
    state.activeCategory = id;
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

  const LANG_CHIP_LIMIT = 12;

  function renderLanguageFilter() {
    const counts = new Map();
    state.apps.forEach((app) => {
      app._languages.forEach((lang) => counts.set(lang, (counts.get(lang) || 0) + 1));
    });
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const visible = state.langExpanded ? sorted : sorted.slice(0, LANG_CHIP_LIMIT);

    // Ensure any currently active language not in top 12 is still visible
    if (!state.langExpanded) {
      const visibleKeys = new Set(visible.map(([k]) => k));
      sorted.forEach((entry) => {
        if (state.activeLanguages.has(entry[0]) && !visibleKeys.has(entry[0])) {
          visible.push(entry);
        }
      });
    }

    const container = document.getElementById("lang-filter");
    container.innerHTML = "";
    visible.forEach(([lang, count]) => {
      const meta = languageMeta(lang);
      const chip = document.createElement("button");
      const active = state.activeLanguages.has(lang);
      chip.className = "lang-chip" + (active ? " active" : "");
      chip.setAttribute("aria-pressed", String(active));
      chip.innerHTML = `${meta.icon ? `<img src="${meta.icon}" alt="" onerror="this.remove()">` : ""}<span>${escapeHtml(meta.label)}</span>`;
      chip.title = `${meta.label} (${count})`;
      chip.addEventListener("click", () => toggleLanguageFilter(lang));
      container.appendChild(chip);
    });

    if (sorted.length > LANG_CHIP_LIMIT) {
      const more = document.createElement("button");
      more.className = "lang-more-btn";
      more.textContent = state.langExpanded ? "Show less" : `+${sorted.length - LANG_CHIP_LIMIT} more`;
      more.addEventListener("click", () => {
        state.langExpanded = !state.langExpanded;
        renderLanguageFilter();
      });
      container.appendChild(more);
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
        label: "With Screenshots",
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
        label: "Active only",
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
    if (state.sort === "recently-added") {
      return apps.slice().sort((a, b) => a._index - b._index);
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
    return '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';
  }

  function globeIconSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/></svg>';
  }

  function cameraIconSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
  }

  function shareIconSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';
  }

  function downloadIconSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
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

  function renderPlaceholderStage(shotWrap, app, iconUrl, repoUrl, siteUrl) {
    shotWrap.innerHTML = "";
    shotWrap.className = "card-screenshot-wrap is-placeholder";
    const accent = avatarColor(app.title || "?");
    shotWrap.style.setProperty("--app-accent", accent);

    const repoSlug = extractRepoSlug(repoUrl || siteUrl) || (app.title || "macOS App");
    const primaryCatId = (app._categoryList && app._categoryList[0]) || "";
    const primaryCatObj = state.categoryById.get(primaryCatId);
    const catLabel = primaryCatObj ? primaryCatObj.title : (primaryCatId ? titleCase(primaryCatId) : "macOS");
    const primaryLang = (app._languages && app._languages[0]) ? languageMeta(app._languages[0]).label : "";

    const win = document.createElement("div");
    win.className = "placeholder-window";

    const bar = document.createElement("div");
    bar.className = "placeholder-window-bar";
    bar.innerHTML = `
      <span class="pw-dots"><i></i><i></i><i></i></span>
      <span class="pw-slug">${escapeHtml(repoSlug)}</span>
    `;
    win.appendChild(bar);

    const stage = document.createElement("div");
    stage.className = "placeholder-window-stage";

    if (iconUrl) {
      const img = document.createElement("img");
      img.className = "pw-icon";
      img.loading = "lazy";
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      img.src = iconUrl;
      img.alt = "";
      img.onerror = () => {
        const fb = buildIconFallback(app.title);
        fb.classList.add("pw-icon-fallback");
        img.replaceWith(fb);
      };
      stage.appendChild(img);
    } else {
      const fb = buildIconFallback(app.title);
      fb.classList.add("pw-icon-fallback");
      stage.appendChild(fb);
    }

    const metaRow = document.createElement("div");
    metaRow.className = "pw-meta";
    const pills = [catLabel, primaryLang].filter(Boolean);
    if (typeof app._stars === "number") {
      pills.unshift(`★ ${formatStars(app._stars)}`);
    }
    metaRow.innerHTML = pills.map((p) => `<span class="pw-pill">${escapeHtml(p)}</span>`).join("");
    stage.appendChild(metaRow);

    win.appendChild(stage);
    shotWrap.appendChild(win);
  }

  function buildCard(app) {
    const card = document.createElement("article");
    card.className = "app-card" + (app._hasScreenshots ? "" : " no-screenshots") + (app._archived ? " is-archived" : "");
    card.setAttribute("data-app-slug", app._slug);

    const repoUrl = sanitizeUrl(app.repo_url);
    const siteUrl = sanitizeUrl(app.official_site);
    const iconUrl = sanitizeUrl(app.icon_url);
    const hasShots = app._hasScreenshots;
    const isFav = state.favorites.has(app._key);

    // Screenshot container or macOS Window Placeholder (visual grid view)
    const shotWrap = document.createElement("div");
    if (hasShots) {
      shotWrap.className = "card-screenshot-wrap loading-shimmer";
      shotWrap.setAttribute("role", "button");
      shotWrap.setAttribute("tabindex", "0");
      shotWrap.setAttribute("aria-label", `View screenshots for ${app.title || "app"}`);

      const shotImg = document.createElement("img");
      shotImg.className = "card-screenshot";
      shotImg.loading = "lazy";
      shotImg.decoding = "async";
      shotImg.referrerPolicy = "no-referrer";
      shotImg.alt = `${app.title || "App"} preview`;
      shotImg.src = app.screenshots[0];

      shotImg.onload = () => {
        shotWrap.classList.remove("loading-shimmer");
      };
      shotImg.onerror = () => {
        // Gracefully fall back to the macOS window preview banner so grid alignment never breaks
        renderPlaceholderStage(shotWrap, app, iconUrl, repoUrl, siteUrl);
      };

      shotWrap.appendChild(shotImg);

      // Multiple screenshot badge
      if (app.screenshots.length > 1) {
        const badge = document.createElement("div");
        badge.className = "screenshot-badge";
        badge.innerHTML = `📷 ${app.screenshots.length}`;
        shotWrap.appendChild(badge);
      }

      // Hover overlay with Quick Look button
      const overlay = document.createElement("div");
      overlay.className = "screenshot-hover-overlay";
      overlay.innerHTML = `<span class="screenshot-quicklook-pill"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg> Quick Look</span>`;
      shotWrap.appendChild(overlay);

      shotWrap.addEventListener("click", () => {
        if (shotWrap.classList.contains("is-placeholder")) {
          const targetUrl = repoUrl || siteUrl;
          if (targetUrl) window.open(targetUrl, "_blank", "noopener,noreferrer");
        } else {
          openQuickLook(app, 0);
        }
      });
      shotWrap.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          shotWrap.click();
        }
      });
    } else {
      renderPlaceholderStage(shotWrap, app, iconUrl, repoUrl, siteUrl);
      const targetUrl = repoUrl || siteUrl;
      if (targetUrl) {
        shotWrap.setAttribute("role", "link");
        shotWrap.setAttribute("tabindex", "0");
        shotWrap.setAttribute("aria-label", `Open ${app.title || "app"} repository`);
        shotWrap.addEventListener("click", () => {
          window.open(targetUrl, "_blank", "noopener,noreferrer");
        });
        shotWrap.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            window.open(targetUrl, "_blank", "noopener,noreferrer");
          }
        });
      }
    }
    card.appendChild(shotWrap);

    // Card Body
    const body = document.createElement("div");
    body.className = "app-card-body";

    // Head (Icon + Title + Category + Star)
    const head = document.createElement("div");
    head.className = "app-card-head";

    if (iconUrl) {
      const img = document.createElement("img");
      img.className = "app-icon";
      img.loading = "lazy";
      img.decoding = "async";
      img.src = iconUrl;
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.onerror = () => { img.replaceWith(buildIconFallback(app.title)); };
      head.appendChild(img);
    } else {
      head.appendChild(buildIconFallback(app.title));
    }

    const titleWrap = document.createElement("div");
    titleWrap.className = "app-title-wrap";

    const titleH3 = document.createElement("h3");
    titleH3.className = "app-title";
    const titleLink = document.createElement("a");
    titleLink.href = repoUrl || siteUrl || "#";
    titleLink.target = "_blank";
    titleLink.rel = "noopener noreferrer";
    titleLink.innerHTML = highlightMatches(app.title || "Untitled", state.query);
    titleH3.appendChild(titleLink);
    titleWrap.appendChild(titleH3);

    if (app._categoryList && app._categoryList.length > 0) {
      const catRow = document.createElement("div");
      catRow.className = "app-cat-row";
      app._categoryList.forEach((catId) => {
        const catObj = state.categoryById.get(catId);
        const catBtn = document.createElement("button");
        catBtn.type = "button";
        catBtn.className = "app-cat-btn" + (state.activeCategory === catId ? " active" : "");
        catBtn.textContent = catObj ? catObj.title : titleCase(catId);
        catBtn.title = `Filter by ${catBtn.textContent}`;
        catBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          selectCategory(state.activeCategory === catId ? "all" : catId);
        });
        catRow.appendChild(catBtn);
      });
      titleWrap.appendChild(catRow);
    }
    head.appendChild(titleWrap);

    // Favorite star button
    const favBtn = document.createElement("button");
    favBtn.className = "fav-btn" + (isFav ? " is-fav" : "");
    favBtn.setAttribute("data-app-key", app._key);
    favBtn.setAttribute("title", isFav ? "Remove from Favorites" : "Add to Favorites");
    favBtn.setAttribute("aria-label", isFav ? "Remove from Favorites" : "Add to Favorites");
    favBtn.innerHTML = isFav
      ? `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`
      : `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
    favBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFavorite(app);
    });
    head.appendChild(favBtn);

    body.appendChild(head);

    // Description
    const desc = document.createElement("p");
    desc.className = "app-desc";
    desc.innerHTML = highlightMatches(app.short_description || "", state.query);
    body.appendChild(desc);

    // Clickable Language & Repo Metadata Tags
    const tags = document.createElement("div");
    tags.className = "app-tags";

    if (typeof app._stars === "number") {
      const starTag = document.createElement("span");
      starTag.className = "tag tag-stars";
      const tipParts = [`${app._stars.toLocaleString()} stars`];
      if (typeof app._forks === "number") tipParts.push(`${app._forks.toLocaleString()} forks`);
      if (app._createdAt) tipParts.push(`Created: ${app._createdAt.slice(0, 10)}`);
      if (app._pushedAt) tipParts.push(`Last commit: ${app._pushedAt.slice(0, 10)}`);
      starTag.title = tipParts.join(" • ");
      starTag.innerHTML = `★ ${escapeHtml(formatStars(app._stars))}`;
      tags.appendChild(starTag);
    }

    app._languages.slice(0, 3).forEach((lang) => {
      const meta = languageMeta(lang);
      const tag = document.createElement("button");
      tag.type = "button";
      const isActive = state.activeLanguages.has(lang);
      tag.className = "tag lang tag-btn" + (isActive ? " active" : "");
      tag.title = `Filter by ${meta.label}`;
      tag.innerHTML = `${meta.icon ? `<img src="${meta.icon}" alt="" onerror="this.remove()">` : ""}${escapeHtml(meta.label)}`;
      tag.addEventListener("click", () => toggleLanguageFilter(lang));
      tags.appendChild(tag);
    });
    if (app._languages.length > 3) {
      const extra = document.createElement("span");
      extra.className = "tag";
      extra.textContent = `+${app._languages.length - 3}`;
      extra.title = app._languages.slice(3).map((l) => languageMeta(l).label).join(", ");
      tags.appendChild(extra);
    }

    if (app._license) {
      const licTag = document.createElement("span");
      licTag.className = "tag tag-license";
      licTag.title = `License: ${app._license}`;
      licTag.textContent = app._license;
      tags.appendChild(licTag);
    }

    if (app._archived) {
      const archTag = document.createElement("span");
      archTag.className = "tag tag-archived";
      archTag.title = "This GitHub repository has been archived by its owner";
      archTag.textContent = "Archived";
      tags.appendChild(archTag);
    } else if (app._pushedAt) {
      const rel = formatRelativeDate(app._pushedAt);
      if (rel) {
        const updTag = document.createElement("span");
        updTag.className = "tag tag-updated";
        updTag.title = `Last commit pushed on ${app._pushedAt}`;
        updTag.textContent = rel;
        tags.appendChild(updTag);
      }
    }

    body.appendChild(tags);

    // Links / Actions
    const links = document.createElement("div");
    links.className = "app-links";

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
        dl.innerHTML = `${downloadIconSvg()}<span>${escapeHtml(formatReleaseTag(app._latestRelease.tag))}</span>`;
        links.appendChild(dl);
      }
    }

    if (hasShots) {
      const previewBtn = document.createElement("button");
      previewBtn.type = "button";
      previewBtn.className = "btn-preview-shots";
      previewBtn.innerHTML = `${cameraIconSvg()}<span>Preview</span>`;
      previewBtn.title = `View screenshots (${app.screenshots.length})`;
      previewBtn.addEventListener("click", () => openQuickLook(app, 0));
      links.appendChild(previewBtn);
    }

    if (repoUrl) {
      const a = document.createElement("a");
      a.href = repoUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.innerHTML = `${githubIconSvg()}<span>Repo</span>`;
      links.appendChild(a);
    }
    if (siteUrl && siteUrl !== repoUrl) {
      const a = document.createElement("a");
      a.href = siteUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.innerHTML = `${globeIconSvg()}<span>Website</span>`;
      links.appendChild(a);
    }

    const shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "btn-share-app";
    shareBtn.title = `Copy direct link to ${app.title}`;
    shareBtn.setAttribute("aria-label", `Copy direct link to ${app.title}`);
    shareBtn.innerHTML = shareIconSvg();
    shareBtn.addEventListener("click", () => {
      copyTextToClipboard(buildAppShareUrl(app), `Copied link to ${app.title}`);
    });
    links.appendChild(shareBtn);

    body.appendChild(links);
    card.appendChild(body);

    return card;
  }

  // Progressive infinite scroll rendering
  function applyFilters() {
    state.filteredApps = sortApps(state.apps.filter(matchesFilters));
    syncUrlState();

    const grid = document.getElementById("app-grid");
    const empty = document.getElementById("empty-state");
    const resultCount = document.getElementById("result-count");

    grid.innerHTML = "";
    state.renderedCount = 0;

    if (state.filteredApps.length === 0) {
      grid.hidden = true;
      empty.hidden = false;
      if (state.observer) state.observer.disconnect();
    } else {
      grid.hidden = false;
      empty.hidden = true;
      renderNextChunk();
      setupIntersectionObserver();
    }

    resultCount.textContent = `${state.filteredApps.length} of ${state.apps.length} apps`;
  }

  function renderNextChunk() {
    if (state.renderedCount >= state.filteredApps.length) return;

    const grid = document.getElementById("app-grid");
    const nextSlice = state.filteredApps.slice(state.renderedCount, state.renderedCount + PAGE_SIZE);
    const fragment = document.createDocumentFragment();

    nextSlice.forEach((app) => {
      fragment.appendChild(buildCard(app));
    });

    grid.appendChild(fragment);
    state.renderedCount += nextSlice.length;

    // Disconnect observer if all items have been rendered
    if (state.renderedCount >= state.filteredApps.length && state.observer) {
      state.observer.disconnect();
    }
  }

  function setupIntersectionObserver() {
    if (state.observer) state.observer.disconnect();

    const sentinel = document.getElementById("scroll-sentinel");
    if (!sentinel) return;

    state.observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          renderNextChunk();
        }
      });
    }, {
      rootMargin: "600px", // Pre-render before reaching the bottom
    });

    state.observer.observe(sentinel);
  }

  function updateQuickTogglesUI() {
    const shotBtn = document.getElementById("filter-has-screenshots");
    if (shotBtn) {
      shotBtn.classList.toggle("active", state.filterHasScreenshots);
      shotBtn.setAttribute("aria-pressed", String(state.filterHasScreenshots));
    }
    const activeBtn = document.getElementById("filter-hide-archived");
    if (activeBtn) {
      activeBtn.classList.toggle("active", state.filterHideArchived);
      activeBtn.setAttribute("aria-pressed", String(state.filterHideArchived));
    }
    const favBtn = document.getElementById("filter-favorites");
    if (favBtn) {
      favBtn.classList.toggle("active", state.filterFavorites);
      favBtn.setAttribute("aria-pressed", String(state.filterFavorites));
    }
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

  function setupSort() {
    const select = document.getElementById("sort-select");
    select.value = state.sort;
    select.addEventListener("change", () => {
      state.sort = select.value;
      applyFilters();
    });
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
    const stored = localStorage.getItem("theme");
    if (stored) document.documentElement.setAttribute("data-theme", stored);
    const initialTheme = stored || (prefersDark ? "dark" : "light");
    updateThemeIcon(initialTheme);

    toggle.addEventListener("click", () => {
      const sysDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const current = document.documentElement.getAttribute("data-theme") || (sysDark ? "dark" : "light");
      const next = current === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("theme", next);
      updateThemeIcon(next);
    });
  }

  function setupScrollTop() {
    const btn = document.getElementById("scroll-top");
    window.addEventListener("scroll", () => {
      btn.hidden = window.scrollY < 400;
    }, { passive: true });
    btn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  }

  // ===== QuickLook Lightbox Logic =====
  function openQuickLook(app, index = 0) {
    if (!app.screenshots || app.screenshots.length === 0) return;

    state.quicklookApp = app;
    state.quicklookIndex = index;
    syncUrlState();

    const modal = document.getElementById("quicklook-modal");
    modal.hidden = false;
    document.body.style.overflow = "hidden";

    updateQuickLookView();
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

    // Load image
    spinner.style.display = "block";
    imgEl.style.opacity = "0.2";

    const targetSrc = app.screenshots[index];
    const preload = new Image();
    preload.referrerPolicy = "no-referrer";
    preload.onload = () => {
      imgEl.src = targetSrc;
      imgEl.style.opacity = "1";
      spinner.style.display = "none";
    };
    preload.onerror = () => {
      imgEl.alt = "Failed to load screenshot";
      spinner.style.display = "none";
      imgEl.style.opacity = "0.7";
    };
    preload.src = targetSrc;
  }

  function closeQuickLook() {
    const modal = document.getElementById("quicklook-modal");
    modal.hidden = true;
    document.body.style.overflow = "";
    state.quicklookApp = null;
    syncUrlState();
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
    const closeDot = document.getElementById("quicklook-close-dot");
    const prevBtn = document.getElementById("quicklook-prev");
    const nextBtn = document.getElementById("quicklook-next");

    backdrop.addEventListener("click", closeQuickLook);
    closeBtn.addEventListener("click", closeQuickLook);
    if (closeDot) closeDot.addEventListener("click", closeQuickLook);
    prevBtn.addEventListener("click", quickLookPrev);
    nextBtn.addEventListener("click", quickLookNext);
  }

  // ===== Submit an App Modal Logic =====
  function setupSubmitModal() {
    const modal = document.getElementById("submit-modal");
    const openBtn = document.getElementById("open-submit-modal");
    if (!modal || !openBtn) return;

    const backdrop = document.getElementById("submit-backdrop");
    const closeBtn = document.getElementById("submit-close");
    const closeDot = document.getElementById("submit-close-dot");
    const copyBtn = document.getElementById("copy-submit-json");
    const outputEl = document.getElementById("submit-json-output");

    const fields = ["sub-title", "sub-repo", "sub-categories", "sub-languages", "sub-desc", "sub-icon", "sub-site", "sub-screenshots"];

    function buildEntryJson() {
      const title = document.getElementById("sub-title").value.trim() || "My Mac App";
      const repo_url = document.getElementById("sub-repo").value.trim() || "https://github.com/username/my-mac-app";
      const short_description = document.getElementById("sub-desc").value.trim() || "Short description of what the application does.";
      const categories = document.getElementById("sub-categories").value
        .split(",")
        .map((s) => slugify(s))
        .filter(Boolean);
      const languages = document.getElementById("sub-languages").value
        .split(",")
        .map((s) => normalizeLanguage(s))
        .filter(Boolean);
      const icon_url = document.getElementById("sub-icon").value.trim();
      const official_site = document.getElementById("sub-site").value.trim();
      const screenshots = document.getElementById("sub-screenshots").value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const entry = {
        title,
        short_description,
        categories: categories.length ? categories : ["utilities"],
        repo_url,
      };
      if (icon_url) entry.icon_url = icon_url;
      if (screenshots.length) entry.screenshots = screenshots;
      if (official_site) entry.official_site = official_site;
      entry.languages = languages.length ? languages : ["swift"];

      return JSON.stringify(entry, null, 4);
    }

    function updatePreview() {
      outputEl.textContent = buildEntryJson();
    }

    function openSubmit() {
      updatePreview();
      modal.hidden = false;
      document.body.style.overflow = "hidden";
      document.getElementById("sub-title").focus();
    }

    function closeSubmit() {
      modal.hidden = true;
      document.body.style.overflow = "";
    }

    openBtn.addEventListener("click", openSubmit);
    backdrop.addEventListener("click", closeSubmit);
    closeBtn.addEventListener("click", closeSubmit);
    if (closeDot) closeDot.addEventListener("click", closeSubmit);

    fields.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("input", updatePreview);
    });

    copyBtn.addEventListener("click", () => {
      copyTextToClipboard(buildEntryJson(), "Copied application JSON to clipboard");
    });
  }

  function handleDeepLinkedApp() {
    if (!state.pendingAppSlug) return;
    const slug = state.pendingAppSlug;
    state.pendingAppSlug = null;

    const target = state.apps.find((a) => a._slug === slug || a._titleLower === slug);
    if (!target) return;

    if (target._hasScreenshots) {
      openQuickLook(target, 0);
    } else {
      // Filter search to surface the deep-linked app
      state.query = target._titleLower;
      const input = document.getElementById("search");
      const clearBtn = document.getElementById("search-clear");
      if (input) input.value = target.title;
      if (clearBtn) clearBtn.hidden = false;
      renderSidebar();
      renderActiveFilters();
      applyFilters();
    }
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
          submitModal.hidden = true;
          document.body.style.overflow = "";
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
        }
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
    setupSubmitModal();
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
