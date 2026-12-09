function mountSidebarQuota(expectedOrigin) {
  if (window !== window.top || location.origin !== expectedOrigin || window.__agySidebarQuota) return;

  const settingsSelector = '[data-testid="settings-button"]';
  const refreshInterval = 60_000;
  const translations = /^zh\b/i.test(document.documentElement?.lang || navigator.language)
    ? { title: '模型额度', refresh: '刷新模型额度', pending: '正在读取额度…', unavailable: '暂时无法读取额度', updated: '上次更新', reset: '重置', full: '已满额' }
    : { title: 'Model quota', refresh: 'Refresh model quota', pending: 'Reading quota…', unavailable: 'Quota unavailable', updated: 'Last updated', reset: 'Resets', full: 'Full quota' };
  const makeElement = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  };

  let anchor, mountAnchor, panel, service, groups = [], updatedAt = 0, attemptedAt = 0;
  let timer, requestPending = false, stopped = false, failed = false;
  const style = makeElement('style');
  style.textContent = `
    #agy-sidebar-quota { margin: 6px 10px 8px; padding: 8px 0 2px; min-width: 0; align-self: stretch;
      border-top: 1px solid color-mix(in srgb, currentColor 15%, transparent);
      font: inherit; font-size: 11px; line-height: 1.35; font-variant-numeric: tabular-nums; }
    #agy-sidebar-quota .quota-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    #agy-sidebar-quota .quota-header strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #agy-sidebar-quota .quota-refresh { background: transparent; color: inherit; border: 0; flex-shrink: 0;
      border-radius: 4px; cursor: pointer; padding: 1px 5px; font: inherit; font-size: 15px; }
    #agy-sidebar-quota .quota-refresh:hover { background: color-mix(in srgb, currentColor 9%, transparent); }
    #agy-sidebar-quota table { width: 100%; table-layout: fixed; border-collapse: collapse; text-align: left; }
    #agy-sidebar-quota th, #agy-sidebar-quota td { padding: 3px 3px 2px 0; vertical-align: top; }
    #agy-sidebar-quota th:first-child { width: 43%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #agy-sidebar-quota thead th, #agy-sidebar-quota small, #agy-sidebar-quota .quota-note { opacity: .68; }
    #agy-sidebar-quota small { display: block; font-size: 10px; white-space: nowrap; }
    #agy-sidebar-quota [data-low] b { color: light-dark(#a13229, #ffa194); }
  `;

  function discoverService() {
    if (service) return service;
    const tree = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    // App 2.35 exposes its billing client through an ancestor React context.
    const inspected = new Set();
    for (let node = anchor, count = 0; node && count < 300; node = tree.nextNode(), count++) {
      const key = Object.keys(node).find(name => name.startsWith('__reactFiber$'));
      for (let fiber = node[key]; fiber && !inspected.has(fiber); fiber = fiber.return) {
        inspected.add(fiber);
        const candidate = fiber.memoizedProps?.value?.core?.cloudCodeService;
        if (typeof candidate?.retrieveUserQuotaSummary === 'function') return candidate;
      }
    }
    return null;
  }

  function readGroups(result) {
    const source = (result?.response ?? result)?.groups;
    if (!Array.isArray(source)) return [];
    return source.flatMap(group => {
      if (!Array.isArray(group?.buckets)) return [];
      const buckets = new Map();
      for (const bucket of group.buckets) {
        const value = bucket?.remaining?.value;
        if (bucket?.disabled || bucket?.remaining?.case !== 'remainingFraction' ||
            value == null || !['5h', 'weekly'].includes(bucket.window) || buckets.has(bucket.window)) continue;
        const fraction = Number(value);
        if (!Number.isFinite(fraction)) continue;
        const seconds = Number(bucket.resetTime?.seconds);
        buckets.set(bucket.window, {
          percent: Math.round(Math.max(0, Math.min(1, fraction)) * 100),
          reset: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0
        });
      }
      if (!buckets.size) return [];
      const name = String(group.displayName || translations.title).replace(/\s+models?$/i, '');
      return [{ name: name.replace(/\s+and\s+/i, ' / '), buckets }];
    });
  }

  function fillCell(cell, bucket) {
    if (!bucket) { cell.textContent = '—'; return; }
    cell.append(makeElement('b', `${bucket.percent}%`));
    if (bucket.percent <= 10) cell.dataset.low = '';
    if (bucket.percent === 100) { cell.title = translations.full; return; }
    if (!bucket.reset || !Number.isFinite(new Date(bucket.reset).getTime())) return;
    cell.title = `${translations.reset} ${new Date(bucket.reset).toLocaleString()}`;
    const minutes = Math.max(0, Math.ceil((bucket.reset - Date.now()) / 60_000));
    const countdown = minutes >= 1440 ? `${Math.floor(minutes / 1440)}d ${Math.floor(minutes % 1440 / 60)}h`
      : minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
    cell.append(makeElement('small', countdown));
  }

  const header = makeElement('div', '', 'quota-header');
  const refreshButton = makeElement('button', '↻', 'quota-refresh');
  refreshButton.type = 'button';
  refreshButton.setAttribute('aria-label', translations.refresh);
  refreshButton.addEventListener('click', () => { if (Date.now() - attemptedAt >= 5000) void refresh(); });
  header.append(makeElement('strong', translations.title), refreshButton);
  const content = makeElement('div');

  function render() {
    if (!panel) return;
    refreshButton.title = updatedAt && !failed
      ? `${translations.refresh} · ${translations.updated} ${new Date(updatedAt).toLocaleTimeString()}`
      : translations.refresh;
    if (!groups.length) {
      content.replaceChildren(makeElement('div', failed ? translations.unavailable : translations.pending, 'quota-note'));
      return;
    }
    const table = makeElement('table');
    table.setAttribute('aria-label', translations.title);
    const heading = table.createTHead().insertRow();
    for (const label of ['', '5h', '7d']) heading.append(makeElement('th', label));
    const body = table.createTBody();
    for (const group of groups) {
      const row = body.insertRow();
      const label = makeElement('th', group.name);
      label.scope = 'row';
      label.title = group.name;
      row.append(label);
      fillCell(row.insertCell(), group.buckets.get('5h'));
      fillCell(row.insertCell(), group.buckets.get('weekly'));
    }
    content.replaceChildren(table);
    if (failed) content.append(makeElement('div', `${translations.updated} ${new Date(updatedAt).toLocaleTimeString()}`, 'quota-note'));
  }

  function findMountAnchor(element) {
    let current = element;
    while (current?.parentElement && current.parentElement !== document.body) {
      const { display, flexDirection } = getComputedStyle(current.parentElement);
      if ((display === 'flex' || display === 'inline-flex') && flexDirection.startsWith('row')) {
        current = current.parentElement;
      } else {
        break;
      }
    }
    return current;
  }

  function mount() {
    if (!anchor?.isConnected) {
      anchor = document.querySelector(settingsSelector);
      service = null;
    }
    if (!anchor) return false;
    mountAnchor = findMountAnchor(anchor);
    if (!mountAnchor) return false;
    if (!panel) {
      panel = makeElement('section');
      panel.id = 'agy-sidebar-quota';
      panel.setAttribute('aria-label', translations.title);
      panel.append(header, content);
      document.head.append(style);
      render();
    }
    if (panel.nextElementSibling !== mountAnchor) mountAnchor.before(panel);
    return true;
  }

  async function refresh() {
    if (stopped || requestPending || document.hidden) return;
    clearTimeout(timer);
    if (!mount()) { timer = setTimeout(refresh, 4000); return; }
    attemptedAt = Date.now();
    requestPending = true;
    let nextDelay = refreshInterval;
    try {
      service = discoverService();
      if (!service) { nextDelay = 5000; throw new Error('Billing context unavailable'); }
      const incoming = readGroups(await service.retrieveUserQuotaSummary(true));
      if (!incoming.length) throw new Error('No supported quota windows');
      groups = incoming;
      updatedAt = Date.now();
      failed = false;
      for (const group of groups) {
        for (const bucket of group.buckets.values()) {
          if (bucket.percent < 100 && bucket.reset > updatedAt) {
            nextDelay = Math.min(nextDelay, Math.max(5000, bucket.reset - updatedAt));
          }
        }
      }
    } catch {
      failed = true;
      service = null;
    } finally {
      requestPending = false;
      if (!stopped) { render(); timer = setTimeout(refresh, nextDelay); }
    }
  }

  const overviewToggleSelector =
    'button[aria-label="Toggle Overview Panel"], button[title="Toggle Overview Panel"]';
  const projectFilesLabels = ['Files', 'Folders', '文件', '文件夹'];
  const isVisible = element => element.getClientRects().length > 0 && !element.disabled;
  let openingProjectTree = false;

  function findOverviewToggle(target) {
    const toggles = [...document.querySelectorAll(overviewToggleSelector)].filter(isVisible);
    if (toggles.length <= 1) return toggles[0];
    for (let parent = target; parent instanceof Element; parent = parent.parentElement) {
      const matches = toggles.filter(toggle => parent.contains(toggle));
      if (matches.length === 1) return matches[0];
      if (matches.length > 1) break;
    }
  }

  function visibleButton(labels, scope = document) {
    return [...scope.querySelectorAll('button,[role="button"]')].find(button => {
      if (!isVisible(button)) return false;
      const names = [
        button.getAttribute('aria-label'), button.innerText, button.textContent, button.title,
        ...[...button.children].map(child => child.textContent)
      ];
      return names.some(name => labels.includes(name?.trim()));
    });
  }

  async function openProjectTree(toggle) {
    const workspaces = visibleButton(['Workspaces', '工作区']);
    if (workspaces) {
      const { x, y, width, height } = workspaces.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      if (workspaces.contains(hit)) return;
    }
    const overviewDialog = () => [...document.querySelectorAll('[role="dialog"]')].find(dialog =>
      isVisible(dialog) &&
      [...dialog.querySelectorAll('h1,h2,h3,[role="heading"]')].some(
        heading => ['Overview', '概览'].includes(heading.textContent.trim())
      )
    );
    const filesButton = () => visibleButton(projectFilesLabels,
      document.getElementById(toggle.getAttribute('aria-controls')) || overviewDialog() || document);
    const files = filesButton();
    if (files) { files.click(); return; }
    toggle.click();
    for (let frame = 0; frame < 48 && !stopped; frame++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const next = filesButton();
      if (next && !stopped) { next.click(); return; }
    }
    if (!stopped && toggle.isConnected && toggle.getAttribute('aria-pressed') === 'true') toggle.click();
  }

  function onProjectTreeShortcut(event) {
    if (event.defaultPrevented || event.isComposing || event.repeat ||
        (event.code !== 'KeyW' && event.key.toLowerCase() !== 'w') ||
        !event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
    if (!location.pathname.startsWith('/c/') ||
        new URLSearchParams(location.search).get('project') === 'outside-of-project') return;
    const modal = event.target instanceof Element && event.target.closest('[role="dialog"]');
    if (modal && !visibleButton(projectFilesLabels, modal)) return;
    const toggle = findOverviewToggle(event.target);
    if (!toggle) return;
    event.preventDefault();
    event.stopPropagation();
    if (openingProjectTree) return;
    openingProjectTree = true;
    void openProjectTree(toggle).finally(() => { openingProjectTree = false; });
  }

  function onWake() {
    if (!document.hidden && Date.now() - attemptedAt >= 20_000) void refresh();
  }
  const observer = new MutationObserver(() => {
    // Keep the widget attached when the desktop app remounts its sidebar.
    if (!panel?.isConnected || !anchor?.isConnected || !mountAnchor?.isConnected ||
        !mountAnchor.contains(anchor) || panel.nextElementSibling !== mountAnchor) mount();
  });
  window.__agySidebarQuota = {
    dispose() {
      stopped = true;
      clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('keydown', onProjectTreeShortcut, true);
      panel?.remove();
      style.remove();
      delete window.__agySidebarQuota;
    },
    status() {
      return {
        visible: Boolean(panel?.getClientRects().length), aboveSettings: Boolean(mountAnchor && panel?.nextElementSibling === mountAnchor),
        groups: groups.length, has5h: groups.some(group => group.buckets.has('5h')),
        has7d: groups.some(group => group.buckets.has('weekly')), updatedAt, failed,
        legacyVisible: Boolean(document.getElementById('ag-quota'))
      };
    }
  };
  observer.observe(document, { childList: true, subtree: true });
  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('focus', onWake);
  window.addEventListener('keydown', onProjectTreeShortcut, true);
  void refresh();
}
