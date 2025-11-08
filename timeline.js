// Timeline — ONLY search in header.
// Per-card: thumbnail + clickable title; Actions dropdown (TXT/JSON/CSV + Delete).
// Thoughts: edit/delete + tags (🏷️). Collapse/expand per-card.
// Global: TXT/JSON/CSV export, clear all. Counts. Psychedelic theme.

document.addEventListener('DOMContentLoaded', () => {
  const cardsEl = document.getElementById('cards');
  const emptyEl = document.getElementById('empty-state');
  const countVideosEl = document.getElementById('count-videos');
  const countThoughtsEl = document.getElementById('count-thoughts');

  // Track which cards are expanded between renders
  const expandedCards = new Set();

  // Search (live)
  const qEl = document.getElementById('q');
  let searchTimer = null;
  qEl.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadAndRender, 120);
  });

  // Header global actions
  document.getElementById('export-txt').addEventListener('click', exportTxt);
  document.getElementById('export-json').addEventListener('click', exportJson);
  document.getElementById('export-csv').addEventListener('click', exportCsv);
  document.getElementById('clear-all').addEventListener('click', clearAll);

  // Click outside to close any card menus
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.card-controls')) closeAllMenus();
  });

  // Card / thought actions via delegation
  cardsEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    // Per-card menu open/close
    if (action === 'open-card-menu') {
      const menu = btn.nextElementSibling;
      if (!menu) return;
      const hidden = menu.classList.contains('hidden');
      closeAllMenus();
      if (hidden) {
        menu.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
      } else {
        btn.setAttribute('aria-expanded', 'false');
      }
      return;
    }

    // Per-card exports
    if (action === 'export-group-txt') { await exportGroupTxt(btn.dataset.key); closeAllMenus(); return; }
    if (action === 'export-group-json') { await exportGroupJson(btn.dataset.key); closeAllMenus(); return; }
    if (action === 'export-group-csv') { await exportGroupCsv(btn.dataset.key); closeAllMenus(); return; }

    // Per-card delete
    if (action === 'delete-video') {
      const videoKey = btn.dataset.key;
      if (!videoKey) return;
      if (!confirm('Delete all thoughts for this video?')) return;
      await mutateStorage((all) => all.filter(t => (t.videoId || t.url || 'unknown') !== videoKey));
      toast('Video thoughts deleted.');
      loadAndRender();
      return;
    }

    // Collapse/expand card
    if (action === 'toggle-card') {
      const card = btn.closest('.card');
      const key = btn.dataset.key;
      const list = card.querySelector('.list');
      if (card.dataset.expanded === 'true') {
        collapseList(card, list);
        expandedCards.delete(key);
      } else {
        expandList(card, list);
        expandedCards.add(key);
      }
      updateToggleText(btn, list);
      return;
    }

    // Per-thought edit/delete/tags
    if (action === 'edit-thought') {
      const id = btn.dataset.id;
      if (!id) return;
      const all = await getAll();
      const t = all.find(x => String(x.id) === String(id));
      if (!t) return;
      const updated = prompt('Edit thought text:', t.text || '');
      if (updated === null) return;
      await mutateStorage((arr) => arr.map(x => (String(x.id) === String(id) ? ({ ...x, text: String(updated).trim() }) : x)));
      toast('Thought updated.');
      loadAndRender();
      return;
    }

    if (action === 'delete-thought') {
      const id = btn.dataset.id;
      if (!id) return;
      if (!confirm('Delete this thought?')) return;
      await mutateStorage((arr) => arr.filter(x => String(x.id) !== String(id)));
      toast('Thought deleted.');
      loadAndRender();
      return;
    }

    if (action === 'edit-tags') {
      const id = btn.dataset.id;
      if (!id) return;
      const all = await getAll();
      const t = all.find(x => String(x.id) === String(id));
      const curr = (t?.tags || []).join(', ');
      const input = prompt('Edit tags (comma-separated):', curr);
      if (input === null) return;
      const tags = input.split(',').map(s => s.trim()).filter(Boolean);
      await mutateStorage((arr) => arr.map(x => (String(x.id) === String(id) ? ({ ...x, tags }) : x)));
      toast('Tags updated.');
      loadAndRender();
      return;
    }
  });

  // Re-measure lists on resize (debounced)
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => clampAllLists(), 120);
  });

  // Initial render
  loadAndRender();

  // ---- Core ----
  async function loadAndRender() {
    const all = await getAll();
    const migrated = migrate(all);
    const filtered = applyFilters(migrated);
    const groups = groupByVideo(filtered);

    const videoCount = Object.keys(groups).length;
    const thoughtCount = filtered.length;
    countVideosEl.textContent = `${videoCount} video${videoCount !== 1 ? 's' : ''}`;
    countThoughtsEl.textContent = `${thoughtCount} thought${thoughtCount !== 1 ? 's' : ''}`;

    if (thoughtCount === 0) {
      emptyEl.classList.remove('hidden');
      cardsEl.innerHTML = '';
      return;
    }

    emptyEl.classList.add('hidden');
    renderGroups(groups, cardsEl);
    clampAllLists();
  }

  async function getAll() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['thoughts'], (res) => resolve(res.thoughts || []));
    });
  }

  function migrate(arr) {
    // Ensure tags: [] exists
    return arr.map(t => ({ tags: [], ...t, tags: Array.isArray(t.tags) ? t.tags : [] }));
  }

  function applyFilters(arr) {
    let out = arr.slice();

    // Text search (title, thought, tags)
    const q = (qEl.value || '').trim().toLowerCase();
    if (q) {
      out = out.filter(t =>
        (t.title || '').toLowerCase().includes(q) ||
        (t.text || '').toLowerCase().includes(q) ||
        (t.tags || []).some(tag => tag.toLowerCase().includes(q))
      );
    }

    // Default sort: newest first
    out.sort((a,b) => new Date(b.timestamp) - new Date(a.timestamp));
    return out;
  }

  function groupByVideo(thoughts) {
    const map = new Map();
    for (const t of thoughts) {
      const key = t.videoId || t.url || 'unknown';
      if (!map.has(key)) map.set(key, {
        key,
        videoId: t.videoId,
        url: t.url,
        title: t.title || deriveTitleFallback(t) || 'Untitled Video',
        items: []
      });
      map.get(key).items.push(t);
      const g = map.get(key);
      if (!g.title && (t.title || deriveTitleFallback(t))) g.title = t.title || deriveTitleFallback(t);
    }
    for (const g of map.values()) {
      g.items.sort((a,b) => new Date(b.timestamp) - new Date(a.timestamp));
    }
    return Array.from(map.values())
      .sort((a,b) => new Date(b.items[0]?.timestamp || 0) - new Date(a.items[0]?.timestamp || 0))
      .reduce((acc, g) => { acc[g.key] = g; return acc; }, {});
  }

  function renderGroups(groups, mount) {
    mount.innerHTML = '';
    for (const key of Object.keys(groups)) {
      mount.appendChild(renderCard(groups[key]));
    }
  }

  function renderCard(group) {
    const card = el('article', 'card');
    if (expandedCards.has(group.key)) card.dataset.expanded = 'true';

    // Head (thumb + meta)
    const head = el('div', 'card-head');

    // Thumbnail
    const thumb = el('div', 'thumb');
    const img = document.createElement('img');
    img.alt = 'thumbnail';
    img.referrerPolicy = 'no-referrer';
    img.src = getThumbnail(group.videoId);
    thumb.appendChild(img);

    // Right side
    const meta = el('div', 'card-meta');

    // Title (anchor)
    const title = el('h3', 'card-title');
    const link = document.createElement('a');
    const href = group.url || (group.videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(group.videoId)}` : '#');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = safe(group.title) || 'Untitled Video';
    link.title = `Open: ${safe(group.title) || 'Video'}`;
    title.appendChild(link);

    // Controls: dropdown under title
    const controls = el('div', 'card-controls');
    const actionsBtn = document.createElement('button');
    actionsBtn.className = 'icon-btn';
    actionsBtn.textContent = '⋯ Actions';
    actionsBtn.title = 'Export or delete';
    actionsBtn.dataset.action = 'open-card-menu';
    actionsBtn.dataset.key = group.key;
    actionsBtn.setAttribute('aria-expanded', 'false');

    const menu = el('div', 'export-menu hidden');
    // Export .txt
    menu.appendChild(menuItem('Export .txt', 'export-group-txt', group.key));
    // Export .json
    menu.appendChild(menuItem('Export .json', 'export-group-json', group.key));
    // Export .csv
    menu.appendChild(menuItem('Export .csv', 'export-group-csv', group.key));
    // Delete all
    const del = menuItem('Delete all from this video', 'delete-video', group.key);
    del.classList.add('danger');
    menu.appendChild(del);

    controls.appendChild(actionsBtn);
    controls.appendChild(menu);

    meta.appendChild(title);
    meta.appendChild(controls);

    head.appendChild(thumb);
    head.appendChild(meta);

    // Thoughts list
    const list = el('div', 'list');
    for (const t of group.items) list.appendChild(renderThought(t, group));

    card.appendChild(head);
    card.appendChild(list);

    // Card toggle
    if (group.items.length > 4) {
      const toggle = document.createElement('button');
      toggle.className = 'card-toggle';
      toggle.dataset.action = 'toggle-card';
      toggle.dataset.key = group.key;
      updateToggleText(toggle, list);
      card.appendChild(toggle);
    }

    // If expanded, ensure list is not clamped
    if (expandedCards.has(group.key)) expandList(card, list);

    return card;
  }

  function renderThought(t, group) {
    const item = el('div', 'item');

    const row1 = el('div', 'row1');

    // Timestamp badge → jump link
    const badge = el('span', 'badge');
    const a = document.createElement('a');
    a.href = buildJumpUrl(group.url || (group.videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(group.videoId)}` : '#'), t.videoTimestamp);
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = formatVideoTime(t.videoTimestamp || 0);
    badge.appendChild(a);

    const meta = el('span', 'meta');
    meta.textContent = `• ${formatWhen(t.timestamp)}`;

    const ops = el('div', 'ops');
    const tagBtn = document.createElement('button');
    tagBtn.className = 'icon-btn';
    tagBtn.textContent = '🏷️';
    tagBtn.title = 'Edit tags';
    tagBtn.dataset.action = 'edit-tags';
    tagBtn.dataset.id = t.id;

    const editBtn = document.createElement('button');
    editBtn.className = 'icon-btn';
    editBtn.textContent = '✏️';
    editBtn.title = 'Edit thought';
    editBtn.dataset.action = 'edit-thought';
    editBtn.dataset.id = t.id;

    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn danger';
    delBtn.textContent = '🗑️';
    delBtn.title = 'Delete thought';
    delBtn.dataset.action = 'delete-thought';
    delBtn.dataset.id = t.id;

    ops.appendChild(tagBtn);
    ops.appendChild(editBtn);
    ops.appendChild(delBtn);

    row1.appendChild(badge);
    row1.appendChild(meta);
    row1.appendChild(ops);

    const text = el('div', 'text');
    text.textContent = t.text || '';

    item.appendChild(row1);
    item.appendChild(text);

    // Tags row
    const tagsRow = el('div', 'tags');
    const tags = Array.isArray(t.tags) ? t.tags : [];
    tags.forEach(tag => {
      const chip = el('span', 'tag');
      chip.textContent = `#${tag}`;
      tagsRow.appendChild(chip);
    });
    if (tags.length) item.appendChild(tagsRow);

    return item;
  }

  // ---- Clamp lists to ~4 items visible when collapsed ----
  function clampAllLists() {
    const lists = cardsEl.querySelectorAll('.list');
    lists.forEach((list) => {
      const card = list.closest('.card');
      if (card?.dataset.expanded === 'true') return; // skip expanded
      clampListToFour(list);
    });
  }
  function clampListToFour(list) {
    list.style.maxHeight = 'unset';
    const items = Array.from(list.querySelectorAll('.item'));
    if (items.length <= 4) { list.style.maxHeight = ''; list.style.overflowY = 'visible'; return; }
    requestAnimationFrame(() => {
      const styles = getComputedStyle(list);
      const gap = parseFloat(styles.rowGap || styles.gap || '0');
      const padTop = parseFloat(styles.paddingTop || '0');
      const padBottom = parseFloat(styles.paddingBottom || '0');
      let total = padTop + padBottom + gap * 3;
      for (let i = 0; i < 4; i++) total += items[i].getBoundingClientRect().height;
      list.style.maxHeight = Math.ceil(total) + 'px';
      list.style.overflowY = 'auto';
    });
  }
  function expandList(card, list) {
    card.dataset.expanded = 'true';
    list.style.maxHeight = 'unset';
    list.style.overflowY = 'visible';
  }
  function collapseList(card, list) {
    card.dataset.expanded = 'false';
    clampListToFour(list);
  }
  function updateToggleText(btn, list) {
    const total = list.querySelectorAll('.item').length;
    const collapsed = (btn.closest('.card')?.dataset.expanded !== 'true');
    const hiddenCount = Math.max(0, total - 4);
    btn.textContent = collapsed ? `Show all (${total})` : 'Collapse';
    if (total <= 4) btn.style.display = 'none';
  }

  // ---- Menu helpers ----
  function closeAllMenus() {
    document.querySelectorAll('.card-controls .export-menu').forEach(m => m.classList.add('hidden'));
    document.querySelectorAll('button[data-action="open-card-menu"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
  }
  function menuItem(label, action, key) {
    const b = document.createElement('button');
    b.className = 'export-item';
    b.textContent = label;
    b.dataset.action = action;
    b.dataset.key = key;
    return b;
  }

  // ---- Global exports ----
  async function exportTxt() {
    const all = applyFilters(migrate(await getAll()));
    if (all.length === 0) return toast('Nothing to export.');
    const groups = groupByVideo(all);

    const lines = [];
    lines.push(`# YouTuber Thought Reaction — Export (${new Date().toISOString()})`);
    for (const key of Object.keys(groups)) {
      const g = groups[key];
      lines.push('');
      lines.push(`## ${safe(g.title)} ${g.url ? `<${g.url}>` : ''}`);
      for (const t of g.items) {
        const tags = (t.tags && t.tags.length) ? ` [${t.tags.join('; ')}]` : '';
        lines.push(`- [${formatVideoTime(t.videoTimestamp || 0)}] ${t.text}${tags}  (${formatWhen(t.timestamp)})`);
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, `ytr_export_${dateStamp()}.txt`);
  }

  async function exportJson() {
    const all = applyFilters(migrate(await getAll()));
    if (all.length === 0) return toast('Nothing to export.');
    const payload = {
      exported_at: new Date().toISOString(),
      total: all.length,
      thoughts: all
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `ytr_export_${dateStamp()}.json`);
  }

  async function exportCsv() {
    const all = applyFilters(migrate(await getAll()));
    if (all.length === 0) return toast('Nothing to export.');
    const csv = buildCsv(all);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `ytr_export_${dateStamp()}.csv`);
  }

  // ---- Per-group exports ----
  async function exportGroupTxt(groupKey) {
    const all = applyFilters(migrate(await getAll()));
    const group = groupByVideo(all)[groupKey];
    if (!group || group.items.length === 0) return toast('Nothing to export for this card.');
    const lines = [];
    lines.push(`# YouTuber Thought Reaction — Card Export (${new Date().toISOString()})`);
    lines.push(`## ${safe(group.title)} ${group.url ? `<${group.url}>` : ''}`);
    for (const t of group.items) {
      const tags = (t.tags && t.tags.length) ? ` [${t.tags.join('; ')}]` : '';
      lines.push(`- [${formatVideoTime(t.videoTimestamp || 0)}] ${t.text}${tags}  (${formatWhen(t.timestamp)})`);
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, `ytr_card_${slug(group.title)}_${dateStamp()}.txt`);
  }

  async function exportGroupJson(groupKey) {
    const all = applyFilters(migrate(await getAll()));
    const group = groupByVideo(all)[groupKey];
    if (!group || group.items.length === 0) return toast('Nothing to export for this card.');
    const payload = {
      exported_at: new Date().toISOString(),
      title: group.title,
      url: group.url || (group.videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(group.videoId)}` : null),
      videoId: group.videoId,
      total: group.items.length,
      thoughts: group.items
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `ytr_card_${slug(group.title)}_${dateStamp()}.json`);
  }

  async function exportGroupCsv(groupKey) {
    const all = applyFilters(migrate(await getAll()));
    const group = groupByVideo(all)[groupKey];
    if (!group || group.items.length === 0) return toast('Nothing to export for this card.');
    const csv = buildCsv(group.items, group);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `ytr_card_${slug(group.title)}_${dateStamp()}.csv`);
  }

  // ---- CSV builder ----
  function buildCsv(thoughts, groupOverride=null) {
    const header = [
      'video_title','video_url','video_id',
      'thought_id','thought_text','video_timestamp','thought_timestamp_iso','tags'
    ];
    const lines = [header.map(csvCell).join(',')];
    for (const t of thoughts) {
      const title = groupOverride?.title || t.title || '';
      const url = groupOverride?.url || t.url || (t.videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(t.videoId)}` : '');
      const id = t.id ?? '';
      const text = t.text ?? '';
      const vts = Number.isFinite(+t.videoTimestamp) ? +t.videoTimestamp : '';
      const ts = t.timestamp ? new Date(t.timestamp).toISOString() : '';
      const tags = Array.isArray(t.tags) ? t.tags.join(';') : '';
      const row = [title, url, t.videoId || '', id, text, vts, ts, tags].map(csvCell).join(',');
      lines.push(row);
    }
    return lines.join('\n');
  }
  function csvCell(v) {
    const s = String(v ?? '');
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  // ---- Clear all (global) ----
  async function clearAll() {
    if (!confirm('Delete ALL thoughts from ALL videos? This cannot be undone.')) return;
    await setAll([]);
    expandedCards.clear();
    loadAndRender();
    toast('All thoughts cleared.');
  }

  // ---- Storage helpers ----
  function setAll(arr) {
    return new Promise((resolve) => chrome.storage.local.set({ thoughts: arr }, resolve));
  }
  async function mutateStorage(mutator) {
    const all = await getAll();
    const next = mutator(all.slice());
    return setAll(next);
  }

  // ---- Helpers ----
  function el(tag, cls) { const x = document.createElement(tag); if (cls) x.className = cls; return x; }
  function safe(s) { return String(s ?? '').replace(/\r?\n/g, ' ').trim(); }
  function slug(s) { return safe(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,''); }
  function dateStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    a.remove(); URL.revokeObjectURL(url);
  }
  function getThumbnail(videoId) {
    if (!videoId) return 'data:image/svg+xml;utf8,' + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270">
         <rect width="100%" height="100%" fill="#0d0221"/>
         <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle"
               fill="#7a5cff" font-family="Arial" font-size="18">No Thumbnail</text>
       </svg>`
    );
    return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
  }
  function buildJumpUrl(base, seconds=0) {
    if (!base) return '#';
    try {
      const u = new URL(base);
      if (seconds > 0) {
        if (u.searchParams.has('t')) u.searchParams.delete('t');
        u.searchParams.set('t', String(seconds));
      }
      return u.toString();
    } catch {
      return base;
    }
  }
  function deriveTitleFallback(t) {
    try {
      if (!t?.url) return null;
      const u = new URL(t.url);
      if (u.hostname.includes('youtube') || u.hostname.includes('youtu.be')) return 'YouTube Video';
      return u.hostname.replace(/^www\./,'');
    } catch { return null; }
  }
  function formatWhen(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const now = Date.now();
    const diff = now - d.getTime();
    if (diff < 60_000) return 'just now';
    if (diff < 3_600_000) { const m = Math.floor(diff / 60_000); return `${m} min${m>1?'s':''} ago`; }
    if (diff < 86_400_000) { const h = Math.floor(diff / 3_600_000); return `${h} hr${h>1?'s':''} ago`; }
    return d.toLocaleString([], { year:'numeric', month:'short', day:'2-digit', hour:'2-digit', minute:'2-digit' });
  }
  function formatVideoTime(s=0) {
    s = Math.max(0, parseInt(s, 10) || 0);
    const h = Math.floor(s/3600), m = Math.floor((s%3600)/60), sec = s%60;
    const pad = (n)=>String(n).padStart(2,'0');
    return h>0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
  }
  function toast(msg) {
    const t = document.createElement('div');
    t.textContent = msg;
    Object.assign(t.style, {
      position: 'fixed', bottom: '16px', left: '50%', transform: 'translateX(-50%)',
      background: 'rgba(0,0,0,0.65)', color: '#fff', padding: '10px 14px',
      borderRadius: '10px', fontSize: '13px', zIndex: 9999, border: '1px solid rgba(255,255,255,0.2)'
    });
    document.body.appendChild(t);
    setTimeout(()=> t.remove(), 1600);
  }
});
