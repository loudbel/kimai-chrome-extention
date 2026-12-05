(() => {
  const PANEL_ID = "kimai-trello-panel-root";
  const BTN_ATTR = "data-kimai-card-btn";
  const SLOT_ATTR = "data-kimai-avatar-slot";

  /** @type {any[] | null} */
  let lastActive = null;
  let injectScheduled = false;

  function send(type, payload = {}) {
    return chrome.runtime.sendMessage({ type, ...payload });
  }

  function showToast(message, type = "") {
    const existing = document.querySelector(".kimai-trello-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.className = `kimai-trello-toast ${type}`.trim();
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3200);
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalizeCardUrl(href) {
    if (!href) return "";
    try {
      const url = new URL(href, "https://trello.com");
      const match = url.pathname.match(/\/c\/([a-zA-Z0-9]+)/);
      if (!match) return url.origin + url.pathname.replace(/\/$/, "");
      return `https://trello.com/c/${match[1]}`;
    } catch {
      return "";
    }
  }

  function getModalCardUrl() {
    return normalizeCardUrl(location.href);
  }

  function getModalCardTitle() {
    const selectors = [
      'textarea[data-testid="card-back-name"]',
      '[data-testid="card-back-title-input"]',
      "#card-back-name",
      ".js-card-detail-title-input",
      'h2[data-testid="card-back-name"]',
      ".window-title h2",
    ];

    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (!el) continue;
      const value =
        "value" in el && typeof el.value === "string"
          ? el.value
          : el.textContent || "";
      const trimmed = value.trim();
      if (trimmed) return trimmed;
    }

    return document.title.replace(/\s*\|.*$/, "").trim() || "Trello card";
  }

  function buildDescription(title, url) {
    return `${title}\n${url}`;
  }

  function descriptionMatchesCard(description, cardUrl) {
    if (!description || !cardUrl) return false;
    return String(description).includes(cardUrl);
  }

  function findCardRoots() {
    /** @type {Map<string, Element>} */
    const byUrl = new Map();

    document
      .querySelectorAll('[data-testid="trello-card"]')
      .forEach((el) => {
        const info = resolveCardInfoFromRoot(el);
        if (info.url && !byUrl.has(info.url)) byUrl.set(info.url, el);
      });

    // Legacy list-card markup
    document.querySelectorAll("a.list-card[href*='/c/']").forEach((el) => {
      const info = resolveCardInfoFromRoot(el);
      if (info.url && !byUrl.has(info.url)) byUrl.set(info.url, el);
    });

    return Array.from(byUrl.values());
  }

  /**
   * @param {Element} cardRoot
   */
  function resolveCardInfoFromRoot(cardRoot) {
    const anchor =
      cardRoot.matches('a[href*="/c/"]')
        ? cardRoot
        : cardRoot.querySelector('a[href*="/c/"]');
    const href =
      (anchor && (anchor.getAttribute("href") || anchor.href)) || "";
    const url = normalizeCardUrl(href);
    const titleEl =
      cardRoot.querySelector('[data-testid="card-name"]') || anchor;
    const title = (titleEl?.textContent || "")
      .replace(/\s+/g, " ")
      .trim();
    return { title: title || "Trello card", url };
  }

  /**
   * Read Trello label names from a card front or open modal.
   * @param {Element | null} [scope]
   * @returns {string[]}
   */
  function getTrelloLabelNames(scope) {
    const root = scope || document;
    const names = new Set();
    const nodes = root.querySelectorAll(
      '[data-testid="compact-card-label"], [data-testid="card-label"], .card-label, [data-testid="card-back-labels"] span[title], [data-testid="card-back-labels"] [data-testid="card-label"]'
    );
    nodes.forEach((el) => {
      const raw =
        el.getAttribute("aria-label") ||
        el.getAttribute("title") ||
        el.textContent ||
        "";
      const cleaned = raw
        .replace(/^Color:\s*/i, "")
        .replace(/\s+label$/i, "")
        .trim();
      if (cleaned) names.add(cleaned);
    });
    return Array.from(names);
  }

  /**
   * Only mount just before assigned member avatars (no fallback before the card).
   * @param {Element} cardRoot
   * @returns {{ host: Element, before: Element } | null}
   */
  function findAvatarMount(cardRoot) {
    const firstMember =
      cardRoot.querySelector('[data-testid="card-front-member"]') ||
      cardRoot.querySelector(".member");

    if (!firstMember) return null;

    const host =
      firstMember.closest('[data-testid="card-front-members"]') ||
      firstMember.closest(".list-card-members") ||
      firstMember.parentElement;

    if (!host) return null;
    return { host, before: firstMember };
  }

  function scheduleInject() {
    if (injectScheduled) return;
    injectScheduled = true;
    requestAnimationFrame(() => {
      injectScheduled = false;
      // Remove leftover slots wrongly placed outside avatar rows
      document.querySelectorAll(`[${SLOT_ATTR}]`).forEach((slot) => {
        const inMembers =
          slot.closest('[data-testid="card-front-members"]') ||
          slot.closest(".list-card-members") ||
          slot.parentElement?.querySelector(
            '[data-testid="card-front-member"], .member'
          );
        if (!inMembers) slot.remove();
      });
      injectCardButtons();
      paintRunningState();
    });
  }

  /**
   * @param {Element} cardRoot
   */
  function ensureCardButton(cardRoot) {
    if (!(cardRoot instanceof HTMLElement)) return;

    const info = resolveCardInfoFromRoot(cardRoot);
    if (!info.url) return;

    // One board button per card URL
    if (
      document.querySelector(
        `[${BTN_ATTR}="1"][data-kimai-card-url="${CSS.escape(info.url)}"]`
      )
    ) {
      return;
    }

    const mount = findAvatarMount(cardRoot);
    if (!mount) return;

    let slot = mount.host.querySelector(`[${SLOT_ATTR}]`);
    if (!slot) {
      slot = document.createElement("span");
      slot.setAttribute(SLOT_ATTR, "1");
      slot.className = "kimai-avatar-slot";
      mount.host.insertBefore(slot, mount.before);
    }

    if (slot.querySelector(`[${BTN_ATTR}]`)) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute(BTN_ATTR, "1");
    btn.setAttribute("data-kimai-card-url", info.url);
    btn.className = "kimai-card-btn";
    btn.title = "Démarrer / arrêter un timer Kimai";
    btn.setAttribute("aria-label", "Kimai timer");
    btn.textContent = "K";

    btn.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const fresh = resolveCardInfoFromRoot(cardRoot);
        openPanel({
          title: fresh.title,
          url: fresh.url || info.url,
          labels: getTrelloLabelNames(cardRoot),
        });
      },
      true
    );

    slot.appendChild(btn);
  }

  function injectCardButtons() {
    for (const cardRoot of findCardRoots()) {
      ensureCardButton(cardRoot);
    }

    injectModalTitleButton();
  }

  function injectModalTitleButton() {
    const modalUrl = getModalCardUrl();
    if (!modalUrl) {
      document.querySelector(`[${BTN_ATTR}="modal"]`)?.remove();
      return;
    }

    const titleHost =
      document.querySelector('[data-testid="card-back-name"]')?.parentElement ||
      document.querySelector(".js-card-detail-title-input")?.parentElement ||
      document.querySelector('[data-testid="card-back-title-input"]')
        ?.parentElement ||
      document.querySelector(".window-title");

    if (!titleHost) return;
    if (titleHost.querySelector(`[${BTN_ATTR}="modal"]`)) return;

    titleHost.classList.add("kimai-modal-title-host");

    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute(BTN_ATTR, "modal");
    btn.setAttribute("data-kimai-card-url", modalUrl);
    btn.className = "kimai-card-btn kimai-card-btn--modal";
    btn.title = "Démarrer / arrêter un timer Kimai";
    btn.setAttribute("aria-label", "Kimai timer");
    btn.textContent = "Kimai";

    btn.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        openPanel({
          title: getModalCardTitle(),
          url: getModalCardUrl(),
          labels: getTrelloLabelNames(document),
        });
      },
      true
    );

    titleHost.appendChild(btn);
  }

  async function refreshActive() {
    try {
      const res = await send("GET_ACTIVE");
      if (!res?.ok) return;
      lastActive = res.data || [];
      paintRunningState();
    } catch {
      // ignore
    }
  }

  function paintRunningState() {
    const active = lastActive || [];
    document.querySelectorAll(`[${BTN_ATTR}]`).forEach((btn) => {
      const url = btn.getAttribute("data-kimai-card-url") || "";
      const matching = active.some((entry) =>
        descriptionMatchesCard(entry.description, url)
      );
      btn.classList.toggle("is-running", matching);
      if (btn.getAttribute(BTN_ATTR) === "modal") {
        btn.textContent = matching ? "Kimai · en cours" : "Kimai";
      }
    });
  }

  function closePanel() {
    document.getElementById(PANEL_ID)?.remove();
  }

  function setPanelStatus(el, message, type = "") {
    el.textContent = message || "";
    el.className = `kimai-trello-status ${type}`.trim();
  }

  async function loadActivities(projectId, selectEl, preferredId) {
    selectEl.disabled = true;
    selectEl.innerHTML = `<option value="">Chargement…</option>`;
    const res = await send("GET_ACTIVITIES", { projectId: Number(projectId) });
    if (!res?.ok) {
      selectEl.innerHTML = `<option value="">Erreur</option>`;
      throw new Error(res?.error || "Échec des activités");
    }

    const activities = res.data || [];
    selectEl.innerHTML = `<option value="">Choisir une activité</option>`;
    for (const activity of activities) {
      const opt = document.createElement("option");
      opt.value = String(activity.id);
      opt.textContent = activity.name;
      selectEl.appendChild(opt);
    }

    const preferred =
      preferredId != null &&
      activities.some((a) => Number(a.id) === Number(preferredId))
        ? String(preferredId)
        : "";
    selectEl.value = preferred;
    selectEl.disabled = false;
  }

  function entityId(value) {
    if (value == null) return null;
    if (typeof value === "object") return Number(value.id);
    return Number(value);
  }

  /**
   * @param {HTMLElement} container
   * @param {string[]} allTags
   * @param {string[]} selectedTags
   */
  function renderTagChecks(container, allTags, selectedTags) {
    container.innerHTML = "";
    if (!allTags.length) {
      container.innerHTML =
        '<p class="kimai-tags-empty">Aucun tag Kimai disponible.</p>';
      return;
    }

    const selected = new Set(
      selectedTags.map((t) => String(t).toLowerCase())
    );

    for (const tag of allTags) {
      const id = `kimai-tag-${tag.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
      const label = document.createElement("label");
      label.className = "kimai-tag-chip";
      label.setAttribute("for", id);

      const input = document.createElement("input");
      input.type = "checkbox";
      input.id = id;
      input.value = tag;
      input.checked = selected.has(String(tag).toLowerCase());

      label.appendChild(input);
      label.appendChild(document.createTextNode(tag));
      container.appendChild(label);
    }
  }

  /**
   * @param {HTMLElement} container
   * @returns {string[]}
   */
  function getSelectedTags(container) {
    return Array.from(
      container.querySelectorAll('input[type="checkbox"]:checked')
    ).map((el) => el.value);
  }

  /**
   * Match Trello labels to Kimai tag names (case-insensitive).
   * @param {string[]} kimaiTags
   * @param {string[]} trelloLabels
   */
  function matchTagsFromLabels(kimaiTags, trelloLabels) {
    const byLower = new Map(
      kimaiTags.map((tag) => [String(tag).toLowerCase(), tag])
    );
    const matched = [];
    for (const label of trelloLabels || []) {
      const hit = byLower.get(String(label).toLowerCase());
      if (hit && !matched.includes(hit)) matched.push(hit);
    }
    return matched;
  }

  /**
   * @param {{ title: string, url: string, labels?: string[] }} card
   */
  async function openPanel(card) {
    closePanel();

    const title = card.title || "Trello card";
    const cardUrl = card.url || getModalCardUrl();
    const defaultDescription = buildDescription(title, cardUrl);
    const trelloLabels = card.labels?.length
      ? card.labels
      : getTrelloLabelNames(document);

    const root = document.createElement("div");
    root.id = PANEL_ID;
    root.className = "kimai-trello-panel-root";
    root.innerHTML = `
      <div class="kimai-trello-panel" role="dialog" aria-modal="true" aria-label="Timer Kimai">
        <h2>Timer Kimai</h2>
        <p class="kimai-trello-card-title">${escapeHtml(title)}</p>
        <div class="kimai-trello-field">
          <label for="kimai-project">Projet</label>
          <select id="kimai-project"></select>
        </div>
        <div class="kimai-trello-field">
          <label for="kimai-activity">Activité</label>
          <select id="kimai-activity"></select>
        </div>
        <div class="kimai-trello-field">
          <span class="kimai-field-label">Tags <em>(optionnel)</em></span>
          <div id="kimai-tags" class="kimai-tags"></div>
        </div>
        <div class="kimai-trello-field">
          <label for="kimai-description">Description</label>
          <textarea id="kimai-description" rows="4"></textarea>
        </div>
        <div class="kimai-trello-actions">
          <button type="button" class="primary" data-action="start">Démarrer</button>
          <button type="button" class="ghost" data-action="save-desc" hidden>Enregistrer</button>
          <button type="button" class="danger" data-action="stop" hidden>Arrêter</button>
          <button type="button" class="ghost" data-action="close">Fermer</button>
        </div>
        <p class="kimai-trello-status">Chargement…</p>
      </div>
    `;

    document.body.appendChild(root);

    const closeBtn = root.querySelector('[data-action="close"]');
    const panel = root.querySelector(".kimai-trello-panel");
    const projectSelect = root.querySelector("#kimai-project");
    const activitySelect = root.querySelector("#kimai-activity");
    const tagsEl = root.querySelector("#kimai-tags");
    const descriptionEl = root.querySelector("#kimai-description");
    const startBtn = root.querySelector('[data-action="start"]');
    const saveDescBtn = root.querySelector('[data-action="save-desc"]');
    const stopBtn = root.querySelector('[data-action="stop"]');
    const statusEl = root.querySelector(".kimai-trello-status");

    descriptionEl.value = defaultDescription;

    root.addEventListener("click", (event) => {
      if (event.target === root) closePanel();
    });
    closeBtn?.addEventListener("click", closePanel);
    panel?.addEventListener("click", (event) => event.stopPropagation());

    /** @type {any | null} */
    let matchingActive = null;

    try {
      const [projectsRes, activeRes, rememberedRes, tagsRes] =
        await Promise.all([
          send("GET_PROJECTS"),
          send("GET_ACTIVE"),
          send("GET_REMEMBERED"),
          send("GET_TAGS"),
        ]);

      if (!projectsRes?.ok) {
        throw new Error(projectsRes?.error || "Échec projets");
      }
      if (!activeRes?.ok) throw new Error(activeRes?.error || "Échec actifs");
      if (!rememberedRes?.ok) {
        throw new Error(rememberedRes?.error || "Échec mémoire");
      }

      const projects = projectsRes.data || [];
      const active = activeRes.data || [];
      const remembered = rememberedRes.data || {};
      const kimaiTags = tagsRes?.ok ? tagsRes.data || [] : [];
      lastActive = active;

      projectSelect.innerHTML = `<option value="">Choisir un projet</option>`;
      for (const project of projects) {
        const opt = document.createElement("option");
        opt.value = String(project.id);
        opt.textContent = project.name;
        projectSelect.appendChild(opt);
      }

      matchingActive = active.find((entry) =>
        descriptionMatchesCard(entry.description, cardUrl)
      );

      const preferredProject = matchingActive
        ? entityId(matchingActive.project)
        : remembered.lastProjectId;
      const preferredActivity = matchingActive
        ? entityId(matchingActive.activity)
        : remembered.lastActivityId;

      if (
        preferredProject != null &&
        projects.some((p) => Number(p.id) === Number(preferredProject))
      ) {
        projectSelect.value = String(preferredProject);
        await loadActivities(
          preferredProject,
          activitySelect,
          preferredActivity
        );
      } else {
        activitySelect.innerHTML = `<option value="">Choisir un projet d'abord</option>`;
      }

      const preselectedTags = matchingActive
        ? Array.isArray(matchingActive.tags)
          ? matchingActive.tags
          : []
        : matchTagsFromLabels(kimaiTags, trelloLabels);

      renderTagChecks(tagsEl, kimaiTags, preselectedTags);

      if (matchingActive) {
        descriptionEl.value =
          matchingActive.description || defaultDescription;
        startBtn.hidden = true;
        saveDescBtn.hidden = false;
        stopBtn.hidden = false;
        projectSelect.disabled = true;
        activitySelect.disabled = true;
        setPanelStatus(
          statusEl,
          `Timer en cours (#${matchingActive.id}) — éditez description/tags puis arrêtez.`,
          "ok"
        );
      } else if (active.length > 0) {
        stopBtn.hidden = false;
        saveDescBtn.hidden = true;
        startBtn.hidden = false;
        setPanelStatus(
          statusEl,
          `Un autre timer tourne (${active.length}). Vérifiez description/tags avant de démarrer.`,
          ""
        );
      } else {
        stopBtn.hidden = true;
        saveDescBtn.hidden = true;
        startBtn.hidden = false;
        setPanelStatus(
          statusEl,
          "Tags optionnels (précochés si une étiquette Trello correspond).",
          ""
        );
      }

      paintRunningState();

      projectSelect.addEventListener("change", async () => {
        const projectId = projectSelect.value;
        if (!projectId) {
          activitySelect.innerHTML = `<option value="">Choisir un projet d'abord</option>`;
          return;
        }
        setPanelStatus(statusEl, "Chargement des activités…", "");
        try {
          await loadActivities(projectId, activitySelect, null);
          setPanelStatus(statusEl, "", "");
        } catch (error) {
          setPanelStatus(statusEl, error.message || String(error), "err");
        }
      });

      saveDescBtn.addEventListener("click", async () => {
        if (!matchingActive?.id) return;
        const nextDescription = descriptionEl.value.trim();
        if (!nextDescription) {
          setPanelStatus(statusEl, "La description ne peut pas être vide.", "err");
          return;
        }
        const tags = getSelectedTags(tagsEl);
        saveDescBtn.disabled = true;
        stopBtn.disabled = true;
        setPanelStatus(statusEl, "Enregistrement…", "");
        try {
          const res = await send("UPDATE_TIMESHEET", {
            id: matchingActive.id,
            description: nextDescription,
            tags,
          });
          if (!res?.ok) throw new Error(res?.error || "Échec enregistrement");
          matchingActive.description = nextDescription;
          matchingActive.tags = tags;
          showToast("Timesheet mis à jour", "ok");
          setPanelStatus(statusEl, "Description et tags enregistrés.", "ok");
          await refreshActive();
        } catch (error) {
          setPanelStatus(statusEl, error.message || String(error), "err");
          showToast(error.message || String(error), "err");
        } finally {
          saveDescBtn.disabled = false;
          stopBtn.disabled = false;
        }
      });

      startBtn.addEventListener("click", async () => {
        const projectId = Number(projectSelect.value);
        const activityId = Number(activitySelect.value);
        const description = descriptionEl.value.trim();
        const tags = getSelectedTags(tagsEl);
        if (!projectId || !activityId) {
          setPanelStatus(
            statusEl,
            "Projet et activité sont obligatoires.",
            "err"
          );
          return;
        }
        if (!description) {
          setPanelStatus(statusEl, "La description est obligatoire.", "err");
          return;
        }

        startBtn.disabled = true;
        stopBtn.disabled = true;
        setPanelStatus(statusEl, "Démarrage…", "");

        try {
          let res = await send("START_TIMER", {
            projectId,
            activityId,
            description,
            tags,
            stopExisting: false,
          });

          if (!res?.ok) throw new Error(res?.error || "Échec du démarrage");

          if (res.data?.needsConfirmation) {
            const ok = window.confirm(
              "Un timer Kimai est déjà en cours. L’arrêter et démarrer celui de cette carte ?"
            );
            if (!ok) {
              setPanelStatus(statusEl, "Démarrage annulé.", "");
              return;
            }
            res = await send("START_TIMER", {
              projectId,
              activityId,
              description,
              tags,
              stopExisting: true,
            });
            if (!res?.ok) throw new Error(res?.error || "Échec du démarrage");
            if (res.data?.needsConfirmation) {
              throw new Error("Impossible d’arrêter le timer précédent.");
            }
          }

          matchingActive = res.data?.timesheet || null;
          showToast("Timer Kimai démarré", "ok");
          setPanelStatus(statusEl, "Timer démarré.", "ok");
          startBtn.hidden = true;
          saveDescBtn.hidden = false;
          stopBtn.hidden = false;
          projectSelect.disabled = true;
          activitySelect.disabled = true;
          await refreshActive();
        } catch (error) {
          setPanelStatus(statusEl, error.message || String(error), "err");
          showToast(error.message || String(error), "err");
        } finally {
          startBtn.disabled = false;
          stopBtn.disabled = false;
        }
      });

      stopBtn.addEventListener("click", async () => {
        startBtn.disabled = true;
        saveDescBtn.disabled = true;
        stopBtn.disabled = true;
        setPanelStatus(statusEl, "Arrêt…", "");
        try {
          const description = descriptionEl.value.trim();
          const tags = getSelectedTags(tagsEl);
          const res = await send("STOP_TIMER", {
            id: matchingActive?.id,
            description: matchingActive
              ? description || undefined
              : undefined,
            tags: matchingActive ? tags : undefined,
          });
          if (!res?.ok) throw new Error(res?.error || "Échec de l’arrêt");
          showToast("Timer Kimai arrêté", "ok");
          setPanelStatus(statusEl, "Timer arrêté.", "ok");
          matchingActive = null;
          stopBtn.hidden = true;
          saveDescBtn.hidden = true;
          startBtn.hidden = false;
          projectSelect.disabled = false;
          activitySelect.disabled = false;
          descriptionEl.value = defaultDescription;
          renderTagChecks(
            tagsEl,
            kimaiTags,
            matchTagsFromLabels(kimaiTags, trelloLabels)
          );
          await refreshActive();
        } catch (error) {
          setPanelStatus(statusEl, error.message || String(error), "err");
          showToast(error.message || String(error), "err");
        } finally {
          startBtn.disabled = false;
          saveDescBtn.disabled = false;
          stopBtn.disabled = false;
        }
      });
    } catch (error) {
      setPanelStatus(statusEl, error.message || String(error), "err");
      if (/not configured/i.test(error.message || "")) {
        showToast(
          "Configurez Kimai dans les options de l’extension d’abord.",
          "err"
        );
      }
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "GET_PAGE_CARD_CONTEXT") return false;
    const url = getModalCardUrl() || "";
    let labels = getTrelloLabelNames(document);
    let title = getModalCardTitle();

    if (!url) {
      // Board view: no single card — return empty
      sendResponse({ ok: true, data: { title: "", url: "", labels: [] } });
      return false;
    }

    // Prefer labels from the open card if possible
    const openCard =
      document.querySelector('[data-testid="card-back-labels"]') || document;
    labels = getTrelloLabelNames(openCard);
    sendResponse({
      ok: true,
      data: { title, url, labels },
    });
    return false;
  });

  const observer = new MutationObserver(() => scheduleInject());
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  window.addEventListener("popstate", scheduleInject);
  setInterval(() => {
    scheduleInject();
    refreshActive();
  }, 4000);

  scheduleInject();
  refreshActive();
})();
