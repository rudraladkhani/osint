(() => {
  const DATA = window.OSINT_DATA;
  if (!DATA || !Array.isArray(DATA.tools)) {
    console.error("OSINT_DATA missing. Ensure data.js loads before app.js.");
    return;
  }

  const STORAGE_SAVED = "osint_in_saved_v1";
  const STORAGE_VIEW = "osint_in_view_v1";
  const PAGE_SIZE = 48;

  const CAT_MAP = new Map(DATA.categories.map((c) => [c.name, c]));

  const state = {
    query: "",
    scope: "all",       // all | india | web | local | saved
    category: "ALL",    // "ALL" or exact category name
    sort: "featured",   // featured | az | za | domain
    view: loadView(),
    visibleLimit: PAGE_SIZE,
    saved: loadSaved(),
  };

  // Pastel monogram fallbacks for offline / missing favicons
  const PASTELS = [
    ["#eef2ff", "#5260e0"],
    ["#fff1f5", "#c84672"],
    ["#ecfbf3", "#23805d"],
    ["#fff5ec", "#c96738"],
    ["#f4f0ff", "#6a48cc"],
    ["#edf7ff", "#2a72b5"],
    ["#fff9e6", "#9f7014"],
  ];

  // DOM references
  const el = {
    headerCountPill: document.getElementById("headerCountPill"),
    savedNavBtn: document.getElementById("savedNavBtn"),
    savedCount: document.getElementById("savedCount"),
    brandHome: document.getElementById("brandHome"),
    searchInput: document.getElementById("searchInput"),
    searchClearBtn: document.getElementById("searchClearBtn"),
    scopeChips: Array.from(document.querySelectorAll(".scope-chip")),
    countAll: document.getElementById("countAll"),
    countIndia: document.getElementById("countIndia"),
    countWeb: document.getElementById("countWeb"),
    countLocal: document.getElementById("countLocal"),
    countSavedChip: document.getElementById("countSavedChip"),
    sidebarCategories: document.getElementById("sidebarCategories"),
    mobileCats: document.getElementById("mobileCats"),
    resultsTitle: document.getElementById("resultsTitle"),
    resultsSubtitle: document.getElementById("resultsSubtitle"),
    sortSelect: document.getElementById("sortSelect"),
    viewBtns: Array.from(document.querySelectorAll(".view-btn")),
    bentoSection: document.getElementById("categoryBentoSection"),
    bentoGrid: document.getElementById("categoryBentoGrid"),
    toolsContainer: document.getElementById("toolsContainer"),
    emptyState: document.getElementById("emptyState"),
    emptyDesc: document.getElementById("emptyDesc"),
    resetFiltersBtn: document.getElementById("resetFiltersBtn"),
    loadMoreWrap: document.getElementById("loadMoreWrap"),
    loadMoreBtn: document.getElementById("loadMoreBtn"),
    footerStats: document.getElementById("footerStats"),
    statusStrip: document.getElementById("statusStrip"),
    infoBtn: document.getElementById("infoBtn"),
    openVerifyBtn: document.getElementById("openVerifyBtn"),
    infoModal: document.getElementById("infoModal"),
    closeModalBtn: document.getElementById("closeModalBtn"),
    modalStatsGrid: document.getElementById("modalStatsGrid"),
    copyVerifyCmdBtn: document.getElementById("copyVerifyCmdBtn"),
    backTopBtn: document.getElementById("backTopBtn"),
    toast: document.getElementById("toast"),
  };

  function loadSaved() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_SAVED) || "[]");
      return new Set(Array.isArray(raw) ? raw : []);
    } catch {
      return new Set();
    }
  }

  function persistSaved() {
    try {
      localStorage.setItem(STORAGE_SAVED, JSON.stringify([...state.saved]));
    } catch {}
  }

  function loadView() {
    try {
      return localStorage.getItem(STORAGE_VIEW) === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  }

  function escapeHtml(str) {
    return String(str ?? "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[m]);
  }

  function hashColor(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    }
    return PASTELS[Math.abs(h) % PASTELS.length];
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 2000);
  }

  function updateCounts() {
    const all = DATA.tools.length;
    const india = DATA.tools.filter((t) => t.scope === "india-direct" || t.scope === "india-popular").length;
    const local = DATA.tools.filter((t) => t.badges.includes("T")).length;
    const web = all - local;
    const saved = state.saved.size;

    el.headerCountPill.textContent = `${all} tools`;
    el.countAll.textContent = all;
    el.countIndia.textContent = india;
    el.countWeb.textContent = web;
    el.countLocal.textContent = local;
    el.countSavedChip.textContent = saved;
    el.savedCount.textContent = saved;
    el.savedNavBtn.classList.toggle("is-active", state.scope === "saved");

    if (DATA.meta.liveChecked) {
      el.statusStrip.innerHTML = `
        <span class="status-dot-soft" style="background:#42b88f"></span>
        <span>Live HTTP check completed${DATA.meta.checkedAt ? ` (${escapeHtml(DATA.meta.checkedAt.slice(0, 10))})` : ""} — only reachable websites shown.</span>
      `;
    }

    el.footerStats.textContent = `${all} sites · ${DATA.categories.length} categories`;
  }

  function matchesScope(tool) {
    switch (state.scope) {
      case "india":
        return tool.scope === "india-direct" || tool.scope === "india-popular";
      case "web":
        return !tool.badges.includes("T");
      case "local":
        return tool.badges.includes("T");
      case "saved":
        return state.saved.has(tool.id);
      default:
        return true;
    }
  }

  function getFilteredTools({ ignoreCategory = false } = {}) {
    const q = state.query.trim().toLowerCase();
    const list = DATA.tools.filter((t) => {
      if (!matchesScope(t)) return false;
      if (!ignoreCategory && state.category !== "ALL" && t.category !== state.category) {
        return false;
      }
      if (!q) return true;
      const hay = `${t.name} ${t.domain} ${t.category} ${t.subcategory} ${t.url} ${t.scope === "india-direct" ? "india" : ""}`.toLowerCase();
      return q.split(/\s+/).every((part) => hay.includes(part));
    });

    const scopeOrder = { "india-direct": 0, "india-popular": 1, global: 2 };
    list.sort((a, b) => {
      if (state.sort === "az") return a.name.localeCompare(b.name);
      if (state.sort === "za") return b.name.localeCompare(a.name);
      if (state.sort === "domain") return a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name);
      // default: featured (India first, then alphabetical)
      const sa = scopeOrder[a.scope] ?? 2;
      const sb = scopeOrder[b.scope] ?? 2;
      if (sa !== sb) return sa - sb;
      return a.name.localeCompare(b.name);
    });

    return list;
  }

  function renderCategories() {
    const scopedTools = getFilteredTools({ ignoreCategory: true });
    const countMap = new Map();
    for (const t of scopedTools) {
      countMap.set(t.category, (countMap.get(t.category) || 0) + 1);
    }

    // Sidebar list
    const sideHtml = [
      `<button type="button" class="side-item ${state.category === "ALL" ? "is-active" : ""}" data-cat="ALL">
        <span class="side-item-left"><span class="side-icon">✨</span><span class="side-name">Overview</span></span>
        <span class="side-count">${scopedTools.length}</span>
      </button>`,
    ];

    // Mobile pills
    const mobHtml = [
      `<button type="button" class="mobile-cat-pill ${state.category === "ALL" ? "is-active" : ""}" data-cat="ALL">✨ All (${scopedTools.length})</button>`,
    ];

    for (const cat of DATA.categories) {
      const cnt = countMap.get(cat.name) || 0;
      if (cnt === 0 && (state.scope !== "all" || state.query)) continue;
      const active = state.category === cat.name ? "is-active" : "";
      sideHtml.push(
        `<button type="button" class="side-item ${active}" data-cat="${escapeHtml(cat.name)}" title="${escapeHtml(cat.name)}">
          <span class="side-item-left"><span class="side-icon">${cat.icon}</span><span class="side-name">${escapeHtml(cat.short || cat.name)}</span></span>
          <span class="side-count">${cnt}</span>
        </button>`
      );
      mobHtml.push(
        `<button type="button" class="mobile-cat-pill ${active}" data-cat="${escapeHtml(cat.name)}">${cat.icon} ${escapeHtml(cat.short || cat.name)} (${cnt})</button>`
      );
    }

    el.sidebarCategories.innerHTML = sideHtml.join("");
    el.mobileCats.innerHTML = mobHtml.join("");
  }

  function renderBentoOverview(showBento) {
    el.bentoSection.hidden = !showBento;
    if (!showBento) return;

    el.bentoGrid.innerHTML = DATA.categories
      .map((cat) => {
        const inTag = cat.indiaCount > 0 ? `<span class="bento-in-dot">· ${cat.indiaCount} IN</span>` : "";
        return `
          <button type="button" class="bento-card" data-cat="${escapeHtml(cat.name)}">
            <span class="bento-icon" style="background:${cat.bg};color:${cat.color}">${cat.icon}</span>
            <span class="bento-info">
              <span class="bento-name">${escapeHtml(cat.name)}</span>
              <span class="bento-meta">
                <span>${cat.count} tools</span>
                ${inTag}
              </span>
            </span>
          </button>
        `;
      })
      .join("");
  }

  function renderBadges(tool, includeCategory) {
    const out = [];
    if (tool.scope === "india-direct") {
      out.push(`<span class="badge badge-india">🇮🇳 India</span>`);
    } else if (tool.scope === "india-popular") {
      out.push(`<span class="badge badge-pop">IN Pick</span>`);
    }
    if (includeCategory) {
      const cat = CAT_MAP.get(tool.category);
      out.push(`<span class="badge badge-cat">${cat ? cat.icon : "·"} ${escapeHtml(cat ? cat.short : tool.category)}</span>`);
    }
    if (tool.badges.includes("T")) out.push(`<span class="badge badge-t" title="Local / installable tool">T</span>`);
    if (tool.badges.includes("R")) out.push(`<span class="badge badge-r" title="Requires registration">R</span>`);
    if (tool.badges.includes("D")) out.push(`<span class="badge badge-d" title="Google dork query">D</span>`);
    if (tool.badges.includes("M") || tool.isTemplate) out.push(`<span class="badge badge-m" title="Manual URL template">M</span>`);
    if (tool.badges.includes("$")) out.push(`<span class="badge badge-paid" title="Paid or freemium">$</span>`);
    return out.join("");
  }

  function buildToolCard(tool, includeCategory) {
    const [bg, fg] = hashColor(tool.domain || tool.name);
    const letter = (tool.name || tool.domain || "O").replace(/[^a-zA-Z0-9]/g, "").charAt(0).toUpperCase() || "O";
    const isSaved = state.saved.has(tool.id);
    const safeUrl = tool.url.replace(/"/g, "&quot;");
    const faviconSrc = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(tool.domain)}&sz=64`;
    const cardCls = `tool-card${tool.scope === "india-direct" ? " is-india" : ""}`;

    return `
      <article class="${cardCls}" data-id="${tool.id}">
        <div class="tool-top">
          <div class="tool-avatar" style="background:${bg};color:${fg}" data-letter="${escapeHtml(letter)}">
            <img src="${faviconSrc}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove(); this.parentElement.textContent=this.parentElement.dataset.letter;" />
          </div>
          <div class="tool-head">
            <h3 class="tool-name" title="${escapeHtml(tool.name)}">${escapeHtml(tool.name)}</h3>
            <div class="tool-domain" title="${escapeHtml(tool.domain)}">${escapeHtml(tool.domain)}</div>
          </div>
          <button type="button" class="fav-btn ${isSaved ? "is-saved" : ""}" data-fav="${tool.id}" title="${isSaved ? "Remove from saved" : "Save tool"}" aria-label="${isSaved ? "Remove from saved" : "Save tool"}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
            </svg>
          </button>
        </div>

        <div class="tool-meta">
          ${renderBadges(tool, includeCategory)}
        </div>

        <div class="tool-foot">
          <button type="button" class="copy-btn" data-copy="${safeUrl}" title="Copy link">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
            </svg>
            <span>Copy</span>
          </button>
          <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="open-btn">
            <span>Open</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="7" y1="17" x2="17" y2="7"/>
              <polyline points="7 7 17 7 17 17"/>
            </svg>
          </a>
        </div>
      </article>
    `;
  }

  function renderMain() {
    updateCounts();
    renderCategories();

    const filtered = getFilteredTools();
    const isOverview = state.category === "ALL" && !state.query.trim() && state.scope === "all";
    renderBentoOverview(isOverview);

    // Heading text
    if (state.category !== "ALL") {
      const cat = CAT_MAP.get(state.category);
      el.resultsTitle.innerHTML = `<span>${cat ? cat.icon : "✨"}</span><span>${escapeHtml(state.category)}</span>`;
      el.resultsSubtitle.textContent = `${filtered.length} ${filtered.length === 1 ? "website" : "websites"} organized by subcategory`;
    } else if (state.scope === "india") {
      el.resultsTitle.textContent = "🇮🇳 India Picks & Everyday Platforms";
      el.resultsSubtitle.textContent = `${filtered.length} tools directly focused on or widely used for OSINT in India`;
    } else if (state.scope === "saved") {
      el.resultsTitle.textContent = "⭐ Your Saved Tools";
      el.resultsSubtitle.textContent = `${filtered.length} bookmarked ${filtered.length === 1 ? "website" : "websites"} stored locally in your browser`;
    } else if (state.scope === "local") {
      el.resultsTitle.textContent = "🛠️ Local & Installable Tools";
      el.resultsSubtitle.textContent = `${filtered.length} open-source tools and utilities to run locally`;
    } else if (state.scope === "web") {
      el.resultsTitle.textContent = "🌐 Web Apps";
      el.resultsSubtitle.textContent = `${filtered.length} browser-based websites ready to open`;
    } else if (state.query.trim()) {
      el.resultsTitle.textContent = `Search: “${state.query.trim()}”`;
      el.resultsSubtitle.textContent = `${filtered.length} matching ${filtered.length === 1 ? "website" : "websites"}`;
    } else {
      el.resultsTitle.textContent = "Browse Categories";
      el.resultsSubtitle.textContent = `Jump into any category above or explore top India-ready tools below (${filtered.length} total)`;
    }

    // Toggle active chip & view buttons
    el.scopeChips.forEach((b) => b.classList.toggle("is-active", b.dataset.scope === state.scope));
    el.viewBtns.forEach((b) => b.classList.toggle("is-active", b.dataset.view === state.view));
    el.searchClearBtn.hidden = !state.query;

    // Empty state
    if (filtered.length === 0) {
      el.toolsContainer.innerHTML = "";
      el.loadMoreWrap.hidden = true;
      el.emptyState.hidden = false;
      el.emptyDesc.textContent =
        state.scope === "saved"
          ? "Tap the star on any tool card to bookmark it here for quick access."
          : "Try a shorter keyword or reset your filters to see all categories.";
      return;
    }

    el.emptyState.hidden = true;
    const gridCls = `tools-grid${state.view === "list" ? " is-list" : ""}`;

    // If inside a single category, group cleanly by subcategory!
    if (state.category !== "ALL") {
      const groups = new Map();
      for (const tool of filtered) {
        const sub = tool.subcategory || "General";
        if (!groups.has(sub)) groups.set(sub, []);
        groups.get(sub).push(tool);
      }
      const sections = [];
      for (const [sub, items] of groups.entries()) {
        sections.push(`
          <div class="group-block">
            <div class="group-header">
              <h3 class="group-title">${escapeHtml(sub)}</h3>
              <span class="group-count">${items.length}</span>
            </div>
            <div class="${gridCls}">
              ${items.map((t) => buildToolCard(t, false)).join("")}
            </div>
          </div>
        `);
      }
      el.toolsContainer.innerHTML = sections.join("");
      el.loadMoreWrap.hidden = true;
      return;
    }

    // Paginated view for All / India / Search / Saved
    const slice = filtered.slice(0, state.visibleLimit);
    const label = isOverview
      ? `<div class="group-header"><h3 class="group-title">✨ Popular &amp; India-Ready Tools</h3><span class="group-count">${filtered.length}</span></div>`
      : "";

    el.toolsContainer.innerHTML = `
      <div class="group-block">
        ${label}
        <div class="${gridCls}">
          ${slice.map((t) => buildToolCard(t, true)).join("")}
        </div>
      </div>
    `;

    if (filtered.length > state.visibleLimit) {
      const remaining = filtered.length - state.visibleLimit;
      el.loadMoreWrap.hidden = false;
      el.loadMoreBtn.textContent = `Show more (${remaining} remaining)`;
    } else {
      el.loadMoreWrap.hidden = true;
    }
  }

  function openModal() {
    const m = DATA.meta;
    el.modalStatsGrid.innerHTML = `
      <div class="mini-stat"><strong>${m.extractedTotal}</strong><span>Extracted</span></div>
      <div class="mini-stat"><strong>${m.keptTotal}</strong><span>Kept (India-ready)</span></div>
      <div class="mini-stat"><strong>${m.excluded?.["non-india-region"] || 0}</strong><span>Foreign-only removed</span></div>
    `;
    el.infoModal.hidden = false;
    el.infoModal.setAttribute("aria-hidden", "false");
  }

  function closeModal() {
    el.infoModal.hidden = true;
    el.infoModal.setAttribute("aria-hidden", "true");
  }

  function selectCategory(cat) {
    state.category = cat;
    state.visibleLimit = PAGE_SIZE;
    renderMain();
    if (cat !== "ALL") {
      document.querySelector(".results-toolbar")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // Event listeners
  el.searchInput.addEventListener("input", (e) => {
    state.query = e.target.value;
    state.visibleLimit = PAGE_SIZE;
    renderMain();
  });

  el.searchClearBtn.addEventListener("click", () => {
    state.query = "";
    el.searchInput.value = "";
    el.searchInput.focus();
    state.visibleLimit = PAGE_SIZE;
    renderMain();
  });

  el.scopeChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      state.scope = chip.dataset.scope;
      if (state.scope === "saved") state.category = "ALL";
      state.visibleLimit = PAGE_SIZE;
      renderMain();
    });
  });

  el.savedNavBtn.addEventListener("click", () => {
    state.scope = state.scope === "saved" ? "all" : "saved";
    state.category = "ALL";
    state.visibleLimit = PAGE_SIZE;
    renderMain();
    document.querySelector(".results-toolbar")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  el.brandHome.addEventListener("click", (e) => {
    e.preventDefault();
    state.query = "";
    state.scope = "all";
    state.category = "ALL";
    state.visibleLimit = PAGE_SIZE;
    el.searchInput.value = "";
    renderMain();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  el.sortSelect.addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderMain();
  });

  el.viewBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.view = btn.dataset.view;
      try {
        localStorage.setItem(STORAGE_VIEW, state.view);
      } catch {}
      renderMain();
    });
  });

  el.loadMoreBtn.addEventListener("click", () => {
    state.visibleLimit += PAGE_SIZE;
    renderMain();
  });

  el.resetFiltersBtn.addEventListener("click", () => {
    state.query = "";
    state.scope = "all";
    state.category = "ALL";
    state.visibleLimit = PAGE_SIZE;
    el.searchInput.value = "";
    renderMain();
  });

  // Delegated clicks for categories, bento, favorite stars, and copy buttons
  document.addEventListener("click", (e) => {
    const catBtn = e.target.closest("[data-cat]");
    if (catBtn) {
      selectCategory(catBtn.dataset.cat);
      return;
    }

    const favBtn = e.target.closest("[data-fav]");
    if (favBtn) {
      const id = favBtn.dataset.fav;
      if (state.saved.has(id)) {
        state.saved.delete(id);
        showToast("Removed from saved");
      } else {
        state.saved.add(id);
        showToast("Saved to favorites ★");
      }
      persistSaved();
      renderMain();
      return;
    }

    const copyBtn = e.target.closest("[data-copy]");
    if (copyBtn) {
      const url = copyBtn.dataset.copy;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url).then(() => showToast("Link copied!")).catch(() => showToast("Could not copy link"));
      } else {
        const ta = document.createElement("textarea");
        ta.value = url;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        showToast("Link copied!");
      }
    }
  });

  el.infoBtn.addEventListener("click", openModal);
  el.openVerifyBtn.addEventListener("click", openModal);
  el.closeModalBtn.addEventListener("click", closeModal);
  el.infoModal.addEventListener("click", (e) => {
    if (e.target === el.infoModal) closeModal();
  });

  el.copyVerifyCmdBtn.addEventListener("click", () => {
    navigator.clipboard?.writeText("python3 verify_links.py").then(() => showToast("Command copied!"));
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== el.searchInput && el.infoModal.hidden) {
      e.preventDefault();
      el.searchInput.focus();
    } else if (e.key === "Escape") {
      if (!el.infoModal.hidden) {
        closeModal();
      } else if (document.activeElement === el.searchInput && state.query) {
        state.query = "";
        el.searchInput.value = "";
        renderMain();
      }
    }
  });

  window.addEventListener("scroll", () => {
    el.backTopBtn.hidden = window.scrollY < 480;
  }, { passive: true });

  el.backTopBtn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // Initial render
  renderMain();
})();

