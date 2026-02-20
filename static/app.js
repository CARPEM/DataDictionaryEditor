'use strict';

// ── State ──────────────────────────────────────────────────────────────────
let elements   = [];
let sortCol    = 'id';
let sortDir    = 'asc';
let configLists = { reach: [], group: [], source: [] };

// Column definitions — order must match table columns in HTML
const COL_DEFS = [
  { col: 'identifier',           label: 'Identifier',        visible: true },
  { col: 'reach',                label: 'Reach',             visible: true },
  { col: 'grp',                  label: 'Group',             visible: true },
  { col: 'data_name',            label: 'Name',              visible: true },
  { col: 'data_name_fr',         label: 'Nom (FR)',          visible: true },
  { col: 'snomed_ct',            label: 'SNOMED CT',         visible: true },
  { col: 'loinc_code',           label: 'LOINC',             visible: true },
  { col: 'fhir_path',            label: 'FHIR path',         visible: true },
  { col: 'description_medical',  label: 'Medical desc',      visible: true },
  { col: 'description_plain_fr', label: 'Plain FR',          visible: true },
  { col: 'source_data',          label: 'Sources',           visible: true },
  { col: 'extraction_type',      label: 'Extraction',        visible: true },
  { col: 'version',              label: 'Version',           visible: true },
  { col: 'status',               label: 'Status',            visible: true },
  { col: 'steward',              label: 'Steward',           visible: true },
  { col: 'technical_owner',      label: 'Tech owner',        visible: true },
];

// ── DOM refs ───────────────────────────────────────────────────────────────
const tbody        = document.getElementById('tbody');
const modalOverlay = document.getElementById('modal-overlay');
const modalTitle   = document.getElementById('modal-title');
const modalForm    = document.getElementById('modal-form');
const modalErrors  = document.getElementById('modal-errors');
const notification = document.getElementById('notification');
const notifAdmin   = document.getElementById('notification-admin');
const fIdentifier  = document.getElementById('f-identifier');
const fReach       = document.getElementById('f-reach');
const fGroup       = document.getElementById('f-group');
const fStatus      = document.getElementById('f-status');

// ── Utility ────────────────────────────────────────────────────────────────
function notify(msg, type = 'success') {
  notification.textContent = msg;
  notification.className = `notification ${type}`;
  clearTimeout(notify._timer);
  notify._timer = setTimeout(() => { notification.className = 'notification hidden'; }, 4000);
}

function notifyAdmin(msg, type = 'success') {
  notifAdmin.textContent = msg;
  notifAdmin.className = `notification ${type}`;
  clearTimeout(notifyAdmin._timer);
  notifyAdmin._timer = setTimeout(() => { notifAdmin.className = 'notification hidden'; }, 4000);
}

function truncate(str, n = 40) {
  if (!str) return '';
  return str.length > n ? str.slice(0, n) + '…' : str;
}

function escHtml(s) {
  if (!s) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function badgeHtml(status) {
  return `<span class="badge badge-${status}">${status}</span>`;
}

// ── API helpers ────────────────────────────────────────────────────────────
async function apiFetch(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || res.statusText);
  }
  if (res.status === 204) return null;
  return res.json();
}

// ── Tab switching ──────────────────────────────────────────────────────────
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const target = btn.dataset.tab;
    document.getElementById('tab-dictionary').classList.toggle('hidden', target !== 'dictionary');
    document.getElementById('tab-import').classList.toggle('hidden', target !== 'import');
    document.getElementById('tab-admin').classList.toggle('hidden', target !== 'admin');
    if (target === 'admin') renderAllConfigLists();
    if (target === 'import') populateImportReach();
  });
});

// ── Config loading ─────────────────────────────────────────────────────────
async function loadConfigs() {
  try {
    const [reach, group, source] = await Promise.all([
      apiFetch('/config/reach'),
      apiFetch('/config/group'),
      apiFetch('/config/source'),
    ]);
    configLists.reach  = reach;
    configLists.group  = group;
    configLists.source = source;
    populateFilterDropdowns();
  } catch (e) {
    console.error('Failed to load configs:', e);
  }
}

function populateFilterDropdowns() {
  const curReach = fReach.value;
  fReach.innerHTML = '<option value="">All</option>' +
    configLists.reach.map(r => `<option value="${escHtml(r.value)}">${escHtml(r.value)}</option>`).join('');
  fReach.value = curReach;

  const curGroup = fGroup.value;
  fGroup.innerHTML = '<option value="">All</option>' +
    configLists.group.map(g => `<option value="${escHtml(g.value)}">${escHtml(g.value)}</option>`).join('');
  fGroup.value = curGroup;
}

// ── Admin rendering ────────────────────────────────────────────────────────
function renderAllConfigLists() {
  renderConfigList('reach',  'cfg-reach');
  renderConfigList('group',  'cfg-group');
  renderConfigList('source', 'cfg-source');
}

function renderConfigList(listName, ulId) {
  const ul    = document.getElementById(ulId);
  const items = configLists[listName];
  if (!items.length) {
    ul.innerHTML = '<li style="color:var(--muted);padding:8px 10px;font-size:13px;border:none">No items yet.</li>';
    return;
  }
  ul.innerHTML = items.map(item => `
    <li data-id="${item.id}" data-list="${listName}">
      <span class="item-label">${escHtml(item.value)}</span>
      <button class="btn-icon btn-cfg-edit" title="Rename">&#9998;</button>
      <button class="btn-icon btn-cfg-delete" title="Delete" style="color:var(--danger)">&#10005;</button>
    </li>
  `).join('');
}

// Admin list interactions (event delegation per list)
['cfg-reach', 'cfg-group', 'cfg-source'].forEach(id => {
  document.getElementById(id).addEventListener('click', async e => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    const itemId   = parseInt(li.dataset.id, 10);
    const listName = li.dataset.list;

    // Delete
    if (e.target.classList.contains('btn-cfg-delete')) {
      const label = li.querySelector('.item-label');
      const val   = label ? label.textContent : '';
      if (!confirm(`Remove '${val}' from ${listName}?`)) return;
      try {
        await apiFetch(`/config/${listName}/${itemId}`, { method: 'DELETE' });
        configLists[listName] = configLists[listName].filter(x => x.id !== itemId);
        renderAllConfigLists();
        populateFilterDropdowns();
        notifyAdmin(`'${val}' removed.`);
      } catch (err) {
        notifyAdmin('Delete failed: ' + err.message, 'error');
      }
      return;
    }

    // Rename: toggle inline input
    if (e.target.classList.contains('btn-cfg-edit')) {
      const label = li.querySelector('.item-label');
      if (!label || li.querySelector('.item-edit-input')) return; // already editing
      const current = label.textContent;

      const input = document.createElement('input');
      input.className = 'item-edit-input';
      input.value = current;
      label.replaceWith(input);
      input.focus();
      input.select();

      let committed = false;
      const commit = async () => {
        if (committed) return;
        committed = true;
        const newVal = input.value.trim();
        if (!newVal || newVal === current) {
          input.replaceWith(label);
          return;
        }
        try {
          const updated = await apiFetch(`/config/${listName}/${itemId}`, {
            method: 'PUT',
            body: JSON.stringify({ value: newVal }),
          });
          const idx = configLists[listName].findIndex(x => x.id === itemId);
          if (idx !== -1) configLists[listName][idx] = updated;
          renderAllConfigLists();
          populateFilterDropdowns();
          notifyAdmin(`Renamed to '${newVal}'.`);
        } catch (err) {
          notifyAdmin('Rename failed: ' + err.message, 'error');
          input.replaceWith(label);
        }
      };

      input.addEventListener('keydown', e => {
        if (e.key === 'Enter')  { e.preventDefault(); commit(); }
        if (e.key === 'Escape') { committed = true; input.replaceWith(label); }
      });
      input.addEventListener('blur', commit);
    }
  });
});

// Add form submission
document.querySelectorAll('.config-add-form').forEach(form => {
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const listName = form.dataset.list;
    const input    = form.querySelector('input[type="text"]');
    const value    = input.value.trim();
    if (!value) return;
    try {
      const item = await apiFetch(`/config/${listName}`, {
        method: 'POST',
        body: JSON.stringify({ value }),
      });
      configLists[listName].push(item);
      renderAllConfigLists();
      populateFilterDropdowns();
      notifyAdmin(`'${value}' added to ${listName}.`);
      input.value = '';
      input.focus();
    } catch (err) {
      notifyAdmin('Add failed: ' + err.message, 'error');
    }
  });
});

// ── Column visibility ──────────────────────────────────────────────────────
const colPickerBtn   = document.getElementById('btn-col-picker');
const colPickerPanel = document.getElementById('col-picker-panel');

function buildColPicker() {
  colPickerPanel.innerHTML = COL_DEFS.map(def => `
    <label>
      <input type="checkbox" data-col="${def.col}" ${def.visible ? 'checked' : ''} />
      ${def.label}
    </label>
  `).join('');
  colPickerPanel.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.addEventListener('change', () => {
      const def = COL_DEFS.find(d => d.col === cb.dataset.col);
      if (def) def.visible = cb.checked;
      applyColVisibility();
    });
  });
}

function applyColVisibility() {
  const allThs = Array.from(document.querySelectorAll('#data-table thead th'));
  COL_DEFS.forEach(def => {
    const th = document.querySelector(`#data-table th[data-col="${def.col}"]`);
    if (!th) return;
    th.style.display = def.visible ? '' : 'none';
    const thIdx = allThs.indexOf(th);
    if (thIdx === -1) return;
    document.querySelectorAll('#data-table tbody tr').forEach(tr => {
      const td = tr.children[thIdx];
      if (td) td.style.display = def.visible ? '' : 'none';
    });
  });
}

colPickerBtn.addEventListener('click', e => {
  e.stopPropagation();
  colPickerPanel.classList.toggle('hidden');
});

document.addEventListener('click', e => {
  if (!colPickerPanel.classList.contains('hidden') &&
      !colPickerPanel.contains(e.target) &&
      e.target !== colPickerBtn) {
    colPickerPanel.classList.add('hidden');
  }
});

// ── Load & render ──────────────────────────────────────────────────────────
async function loadElements() {
  const params = new URLSearchParams();
  if (fIdentifier.value) params.set('identifier', fIdentifier.value);
  if (fReach.value)      params.set('reach', fReach.value);
  if (fGroup.value)      params.set('group', fGroup.value);
  if (fStatus.value)     params.set('status', fStatus.value);
  params.set('sort_by',  sortCol === 'group' ? 'grp' : sortCol);
  params.set('sort_dir', sortDir);

  try {
    elements = await apiFetch(`/elements?${params}`);
    renderTable();
  } catch (e) {
    notify('Failed to load elements: ' + e.message, 'error');
  }
}

function renderTable() {
  document.querySelectorAll('#data-table th[data-col]').forEach(th => {
    th.classList.remove('sort-asc', 'sort-desc');
    const col = th.dataset.col === 'grp' ? 'group' : th.dataset.col;
    if (col === sortCol) th.classList.add(`sort-${sortDir}`);
  });

  if (!elements.length) {
    tbody.innerHTML = `<tr><td colspan="17" class="empty-state">No elements found. Click "+ Add element" to create one.</td></tr>`;
    return;
  }

  tbody.innerHTML = elements.map(el => `
    <tr data-id="${el.id}">
      <td title="${escHtml(el.identifier)}">${escHtml(el.identifier)}</td>
      <td>${escHtml((el.reach || []).join(', '))}</td>
      <td>${escHtml(el.group)}</td>
      <td title="${escHtml(el.data_name)}">${escHtml(truncate(el.data_name, 30))}</td>
      <td title="${escHtml(el.data_name_fr || '')}">${escHtml(truncate(el.data_name_fr || '', 25))}</td>
      <td>${escHtml(el.snomed_ct || '')}</td>
      <td>${escHtml(el.loinc_code || '')}</td>
      <td title="${escHtml(el.fhir_path || '')}">${escHtml(truncate(el.fhir_path || '', 30))}</td>
      <td class="col-desc" title="${escHtml(el.description_medical || '')}">${escHtml(truncate(el.description_medical || '', 55))}</td>
      <td class="col-desc" title="${escHtml(el.description_plain_fr || '')}">${escHtml(truncate(el.description_plain_fr || '', 55))}</td>
      <td title="${escHtml((el.source_data || []).join(', '))}">${escHtml(truncate((el.source_data || []).join(', '), 30))}</td>
      <td>${escHtml(el.extraction_type)}</td>
      <td>${escHtml(el.version)}</td>
      <td>${badgeHtml(el.status)}</td>
      <td title="${escHtml(el.steward)}">${escHtml(truncate(el.steward, 20))}</td>
      <td title="${escHtml(el.technical_owner)}">${escHtml(truncate(el.technical_owner, 20))}</td>
      <td class="row-actions">
        <button class="btn-icon btn-edit" data-id="${el.id}" title="Edit">&#9998;</button>
        <button class="btn-icon btn-export" data-id="${el.id}" title="Export YAML + commit">&#8593;</button>
        <button class="btn btn-danger btn-delete" data-id="${el.id}" title="Delete">&#10005;</button>
      </td>
    </tr>
  `).join('');

  applyColVisibility();
}

// ── Sort ───────────────────────────────────────────────────────────────────
document.querySelectorAll('#data-table th[data-col]').forEach(th => {
  th.addEventListener('click', () => {
    const col = th.dataset.col === 'grp' ? 'group' : th.dataset.col;
    if (sortCol === col) {
      sortDir = sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      sortCol = col;
      sortDir = 'asc';
    }
    loadElements();
  });
});

// ── Filters ────────────────────────────────────────────────────────────────
let filterTimer;
function debouncedLoad() {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(loadElements, 250);
}
fIdentifier.addEventListener('input', debouncedLoad);
fReach.addEventListener('change', loadElements);
fGroup.addEventListener('change', loadElements);
fStatus.addEventListener('change', loadElements);

document.getElementById('btn-reset-filters').addEventListener('click', () => {
  fIdentifier.value = '';
  fReach.value = '';
  fGroup.value = '';
  fStatus.value = '';
  loadElements();
});

// ── Identifier generation ──────────────────────────────────────────────────
function normalizeSegment(str) {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function generateIdentifier(reach, group, dataName) {
  const r = normalizeSegment(reach);
  const g = normalizeSegment(group);
  const d = normalizeSegment(dataName);
  if (!r || !g || !d) return '';
  return `${r}_${g}_${d}`;
}

function getFirstReach() {
  const checked = document.querySelectorAll('#reach-checkboxes input[type="checkbox"]:checked');
  return checked.length ? checked[0].value : '';
}

// ── Modal helpers ──────────────────────────────────────────────────────────
let editingId = null;

function populateModalSelects(element) {
  // Group select
  const groupSel = document.getElementById('group-select');
  const curGroup = element ? element.group : '';
  groupSel.innerHTML = '<option value="">— choose —</option>' +
    configLists.group.map(g =>
      `<option value="${escHtml(g.value)}" ${g.value === curGroup ? 'selected' : ''}>${escHtml(g.value)}</option>`
    ).join('');

  // Reach checkboxes
  const reachDiv  = document.getElementById('reach-checkboxes');
  const curReach  = element ? (element.reach || []) : [];
  reachDiv.innerHTML = configLists.reach.map(r => `
    <label>
      <input type="checkbox" name="reach_cb" value="${escHtml(r.value)}" ${curReach.includes(r.value) ? 'checked' : ''} />
      <span>${escHtml(r.value)}</span>
    </label>
  `).join('');
  if (!configLists.reach.length) {
    reachDiv.innerHTML = '<span style="color:var(--muted);font-size:12px">No reach values configured. Add them in the Admin tab.</span>';
  }

  // Source checkboxes
  const sourceDiv  = document.getElementById('source-checkboxes');
  const curSources = element ? (element.source_data || []) : [];
  sourceDiv.innerHTML = configLists.source.map(s => `
    <label>
      <input type="checkbox" name="source_cb" value="${escHtml(s.value)}" ${curSources.includes(s.value) ? 'checked' : ''} />
      <span>${escHtml(s.value)}</span>
    </label>
  `).join('');
  if (!configLists.source.length) {
    sourceDiv.innerHTML = '<span style="color:var(--muted);font-size:12px">No sources configured. Add them in the Admin tab.</span>';
  }
}

function openModal(element = null) {
  editingId = element ? element.id : null;
  modalTitle.textContent = element ? 'Edit element' : 'New element';
  modalErrors.className = 'error-list hidden';
  modalForm.reset();

  // Populate dynamic selects and checkboxes first
  populateModalSelects(element);

  if (element) {
    for (const [key, val] of Object.entries(element)) {
      // reach and source_data are handled by checkboxes above
      if (key === 'reach' || key === 'source_data') continue;
      const field = modalForm.elements[key];
      if (!field) continue;
      field.value = val ?? '';
    }
  } else {
    modalForm.elements['status'].value  = 'draft';
    modalForm.elements['version'].value = '1.0.0';
  }

  setupIdentifierAutogen(element === null);
  modalOverlay.classList.remove('hidden');
  if (!element) {
    modalForm.elements['data_name'].focus();
  } else {
    modalForm.elements['identifier'].focus();
  }
}

function setupIdentifierAutogen(enabled) {
  const idField   = modalForm.elements['identifier'];
  const groupSel  = document.getElementById('group-select');
  const nameField = modalForm.elements['data_name'];
  const reachDiv  = document.getElementById('reach-checkboxes');

  // Remove previous listeners
  [groupSel, nameField].forEach(f => {
    if (f && f._idGenListener) {
      f.removeEventListener('input',  f._idGenListener);
      f.removeEventListener('change', f._idGenListener);
      delete f._idGenListener;
    }
  });
  if (reachDiv._idGenListener) {
    reachDiv.removeEventListener('change', reachDiv._idGenListener);
    delete reachDiv._idGenListener;
  }

  if (!enabled) return;

  const update = () => {
    const gen = generateIdentifier(getFirstReach(), groupSel.value, nameField.value);
    if (gen) idField.value = gen;
  };

  nameField._idGenListener  = update;
  groupSel._idGenListener   = update;
  reachDiv._idGenListener   = update;

  nameField.addEventListener('input',  update);
  groupSel.addEventListener('change',  update);
  reachDiv.addEventListener('change',  update);
}

function closeModal() {
  modalOverlay.classList.add('hidden');
  editingId = null;
}

document.getElementById('btn-add').addEventListener('click', () => openModal());
document.getElementById('modal-cancel').addEventListener('click', closeModal);
modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

// Regenerate button — always available
document.getElementById('btn-regen-id').addEventListener('click', () => {
  const reach = getFirstReach();
  const group = document.getElementById('group-select').value;
  const name  = modalForm.elements['data_name'].value;
  const gen   = generateIdentifier(reach, group, name);
  if (gen) {
    modalForm.elements['identifier'].value = gen;
  } else {
    notify('Select at least one Reach, a Group, and fill in Data name first.', 'error');
  }
});

// ── SNOMED CT search ────────────────────────────────────────────────────────
(function () {
  const btn        = document.getElementById('btn-snomed-search');
  const panel      = document.getElementById('snomed-panel');
  const termInput  = document.getElementById('snomed-term');
  const resultsDiv = document.getElementById('snomed-results');

  function snomedField() { return modalForm.elements['snomed_ct']; }
  function closePanel()  { panel.classList.add('hidden'); }

  function openPanel() {
    const dataName = modalForm.elements['data_name'].value.trim();
    if (dataName && !termInput.value) termInput.value = dataName;
    panel.classList.remove('hidden');
    termInput.focus();
    termInput.select();
    if (termInput.value.length >= 2) runSearch(termInput.value);
  }

  function renderResults(items) {
    if (!items.length) {
      resultsDiv.innerHTML = '<div class="snomed-msg">No results found.</div>';
      return;
    }
    resultsDiv.innerHTML = items.map(c => `
      <div class="snomed-item" data-cid="${escHtml(c.conceptId)}" data-pt="${escHtml(c.pt)}" data-fsn="${escHtml(c.fsn)}">
        <div class="snomed-item-pt">${escHtml(c.pt || c.fsn)}</div>
        <div class="snomed-item-cid">${escHtml(c.conceptId)}</div>
        ${c.fsn && c.fsn !== c.pt ? `<div class="snomed-item-fsn">${escHtml(c.fsn)}</div>` : ''}
      </div>
    `).join('');
  }

  const SNOWSTORM = 'https://browser.ihtsdotools.org/snowstorm/snomed-ct/browser/MAIN/descriptions';

  async function runSearch(term) {
    resultsDiv.innerHTML = '<div class="snomed-msg">Searching…</div>';
    btn.classList.add('loading');
    try {
      const params = new URLSearchParams({
        term,
        conceptActive: 'true',
        lang: 'english',
        skipTo: '0',
        returnLimit: '25',
      });
      const resp = await fetch(`${SNOWSTORM}?${params}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();

      const seen  = new Set();
      const items = [];
      for (const item of data.items || []) {
        const cid = item.concept?.conceptId;
        if (!cid || seen.has(cid)) continue;
        seen.add(cid);
        items.push({
          conceptId: cid,
          pt:  item.concept?.pt?.term  || '',
          fsn: item.concept?.fsn?.term || '',
        });
      }
      renderResults(items);
    } catch (e) {
      resultsDiv.innerHTML = `<div class="snomed-msg" style="color:var(--danger)">Error: ${escHtml(e.message)}</div>`;
    } finally {
      btn.classList.remove('loading');
    }
  }

  btn.addEventListener('click', () => {
    panel.classList.contains('hidden') ? openPanel() : closePanel();
  });

  let snomedTimer;
  termInput.addEventListener('input', () => {
    clearTimeout(snomedTimer);
    if (termInput.value.length < 2) { resultsDiv.innerHTML = ''; return; }
    snomedTimer = setTimeout(() => runSearch(termInput.value), 350);
  });

  resultsDiv.addEventListener('click', e => {
    const item = e.target.closest('.snomed-item');
    if (!item) return;
    snomedField().value = item.dataset.cid;
    const exprField = modalForm.elements['snomed_expression'];
    if (!exprField.value) exprField.value = item.dataset.fsn || '';
    closePanel();
    termInput.value = '';
  });

  document.addEventListener('click', e => {
    if (!panel.classList.contains('hidden') &&
        !panel.contains(e.target) &&
        e.target !== btn) {
      closePanel();
    }
  });

  document.getElementById('modal-cancel').addEventListener('click', () => {
    closePanel();
    termInput.value = '';
  });
})();

// ── Form submit ────────────────────────────────────────────────────────────
function collectFormData() {
  const fd   = new FormData(modalForm);
  const data = {};
  for (const [k, v] of fd.entries()) data[k] = v;

  // Reach: array from checked checkboxes
  data.reach = Array.from(
    document.querySelectorAll('#reach-checkboxes input[type="checkbox"]:checked')
  ).map(cb => cb.value);

  // Source data: array from checked checkboxes
  data.source_data = Array.from(
    document.querySelectorAll('#source-checkboxes input[type="checkbox"]:checked')
  ).map(cb => cb.value);

  // Remove stray FormData fields from checkbox names
  delete data.reach_cb;
  delete data.source_cb;

  return data;
}

function showFormErrors(msgs) {
  modalErrors.innerHTML = msgs.map(m => `<div>• ${escHtml(m)}</div>`).join('');
  modalErrors.classList.remove('hidden');
}

function validateLocally(data) {
  const errors = [];
  if (!data.identifier?.trim())    errors.push('Identifier is required');
  if (!data.data_name?.trim())     errors.push('Data name is required');
  if (!data.reach?.length)         errors.push('At least one Reach value is required');
  if (!data.group)                 errors.push('Group is required');
  if (!data.extraction_type)       errors.push('Extraction type is required');
  if (!data.version?.trim())       errors.push('Version is required');
  return errors;
}

modalForm.addEventListener('submit', async e => {
  e.preventDefault();
  const data   = collectFormData();
  const errors = validateLocally(data);
  if (errors.length) { showFormErrors(errors); return; }

  try {
    if (editingId !== null) {
      await apiFetch(`/elements/${editingId}`, { method: 'PUT', body: JSON.stringify(data) });
      notify('Element updated.');
    } else {
      await apiFetch('/elements', { method: 'POST', body: JSON.stringify(data) });
      notify('Element created.');
    }
    closeModal();
    loadElements();
  } catch (err) {
    showFormErrors([err.message]);
  }
});

// ── Table row actions (delegated) ──────────────────────────────────────────
tbody.addEventListener('click', async e => {
  const id = parseInt(e.target.dataset.id, 10);
  if (!id) return;

  if (e.target.classList.contains('btn-edit')) {
    const el = elements.find(x => x.id === id);
    if (el) openModal(el);
    return;
  }

  if (e.target.classList.contains('btn-delete')) {
    if (!confirm('Delete this element?')) return;
    try {
      await apiFetch(`/elements/${id}`, { method: 'DELETE' });
      notify('Element deleted.');
      loadElements();
    } catch (err) {
      notify('Delete failed: ' + err.message, 'error');
    }
    return;
  }

  if (e.target.classList.contains('btn-export')) {
    try {
      const res = await apiFetch(`/export/${id}`, { method: 'POST' });
      notify(`Exported ${res.file}${res.committed ? ' and committed to git.' : '.'}`);
    } catch (err) {
      notify('Export failed: ' + err.message, 'error');
    }
  }
});

// ── Bulk export ────────────────────────────────────────────────────────────
document.getElementById('btn-bulk-export').addEventListener('click', async () => {
  try {
    const res = await fetch('/export/bulk', { method: 'POST' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(err.detail || res.statusText);
    }
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = 'data_dictionary.zip';
    a.click();
    URL.revokeObjectURL(url);
    notify('Bulk export downloaded and committed to git.');
  } catch (err) {
    notify('Bulk export failed: ' + err.message, 'error');
  }
});

// ── Patient export ─────────────────────────────────────────────────────────
document.getElementById('btn-patient-export').addEventListener('click', async () => {
  try {
    const res = await fetch('/export/patient');
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(err.detail || res.statusText);
    }
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = 'dictionnaire_patient.csv';
    a.click();
    URL.revokeObjectURL(url);
    notify('Vue patient exportée.');
  } catch (err) {
    notify('Export patient échoué : ' + err.message, 'error');
  }
});

// ── FHIR Questionnaire import ────────────────────────────────────────────
let importParsedElements = [];
const notifImport      = document.getElementById('notification-import');
const importFile       = document.getElementById('import-file');
const btnImportParse   = document.getElementById('btn-import-parse');
const importMeta       = document.getElementById('import-meta');
const importPreview    = document.getElementById('import-preview-wrapper');
const importTbody      = document.getElementById('import-tbody');
const importCheckAll   = document.getElementById('import-check-all');

function notifyImport(msg, type = 'success') {
  notifImport.textContent = msg;
  notifImport.className = `notification ${type}`;
  clearTimeout(notifyImport._timer);
  notifyImport._timer = setTimeout(() => { notifImport.className = 'notification hidden'; }, 5000);
}

function populateImportReach() {
  const div = document.getElementById('import-reach-checkboxes');
  if (!div) return;
  div.innerHTML = configLists.reach.map(r => `
    <label>
      <input type="checkbox" name="import_reach_cb" value="${escHtml(r.value)}" />
      <span>${escHtml(r.value)}</span>
    </label>
  `).join('');
  if (!configLists.reach.length) {
    div.innerHTML = '<span style="color:var(--muted);font-size:12px">No reach values configured. Add them in the Admin tab.</span>';
  }
  updateParseButtonState();
  div.addEventListener('change', updateParseButtonState);
}

function getImportReach() {
  return Array.from(
    document.querySelectorAll('#import-reach-checkboxes input[type="checkbox"]:checked')
  ).map(cb => cb.value);
}

function updateParseButtonState() {
  const hasReach = getImportReach().length > 0;
  const hasFile  = importFile.files.length > 0;
  btnImportParse.disabled = !(hasReach && hasFile);
}

importFile.addEventListener('change', updateParseButtonState);

btnImportParse.addEventListener('click', async () => {
  const reach = getImportReach();
  if (!reach.length) { notifyImport('Select at least one reach value.', 'error'); return; }
  const file = importFile.files[0];
  if (!file) { notifyImport('Select a JSON file.', 'error'); return; }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('reach', JSON.stringify(reach));

  btnImportParse.disabled = true;
  btnImportParse.textContent = 'Parsing\u2026';
  try {
    const res = await fetch('/import/fhir-questionnaire', { method: 'POST', body: formData });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(err.detail || res.statusText);
    }
    const data = await res.json();
    importParsedElements = data.elements;
    renderImportMeta(data.metadata, data.elements.length);
    renderImportPreview(data.elements);
    notifyImport(`Parsed ${data.elements.length} elements from "${data.metadata.title || data.metadata.name || 'questionnaire'}".`);
  } catch (err) {
    notifyImport('Parse failed: ' + err.message, 'error');
    importMeta.classList.add('hidden');
    importPreview.classList.add('hidden');
  } finally {
    btnImportParse.textContent = 'Parse questionnaire';
    updateParseButtonState();
  }
});

function renderImportMeta(meta, count) {
  importMeta.innerHTML = `
    <div class="meta-grid">
      <span class="meta-label">Name:</span><span>${escHtml(meta.name || meta.id || '\u2014')}</span>
      <span class="meta-label">Title:</span><span>${escHtml(meta.title || '\u2014')}</span>
      <span class="meta-label">Status:</span><span>${badgeHtml(meta.status || 'unknown')}</span>
      <span class="meta-label">Date:</span><span>${escHtml(meta.date || '\u2014')}</span>
      <span class="meta-label">Elements:</span><span>${count}</span>
    </div>
  `;
  importMeta.classList.remove('hidden');
}

function renderImportPreview(elems) {
  document.getElementById('import-preview-title').textContent = `Parsed elements (${elems.length})`;
  importTbody.innerHTML = elems.map((el, i) => `
    <tr>
      <td class="col-check"><input type="checkbox" class="import-row-cb" data-idx="${i}" checked /></td>
      <td title="${escHtml(el.group)}">${escHtml(el.group)}</td>
      <td title="${escHtml(el.data_name_fr)}">${escHtml(el.data_name_fr)}</td>
      <td>${escHtml(el._fhir_type)}${el._required ? ' <span class="badge badge-draft" style="font-size:10px">req</span>' : ''}</td>
      <td title="${escHtml(el.identifier)}" class="import-id-cell">${escHtml(el.identifier)}</td>
      <td title="${escHtml(el.description_plain_fr)}">${escHtml(truncate(el.description_plain_fr, 50))}</td>
      <td>${escHtml(el.snomed_ct || '')}</td>
    </tr>
  `).join('');
  importCheckAll.checked = true;
  importPreview.classList.remove('hidden');
}

// Select all / none
importCheckAll.addEventListener('change', () => {
  const checked = importCheckAll.checked;
  importTbody.querySelectorAll('.import-row-cb').forEach(cb => { cb.checked = checked; });
});

document.getElementById('btn-import-select-all').addEventListener('click', () => {
  importCheckAll.checked = true;
  importTbody.querySelectorAll('.import-row-cb').forEach(cb => { cb.checked = true; });
});

document.getElementById('btn-import-select-none').addEventListener('click', () => {
  importCheckAll.checked = false;
  importTbody.querySelectorAll('.import-row-cb').forEach(cb => { cb.checked = false; });
});

// Confirm import
document.getElementById('btn-import-confirm').addEventListener('click', async () => {
  const selected = [];
  importTbody.querySelectorAll('.import-row-cb:checked').forEach(cb => {
    const idx = parseInt(cb.dataset.idx, 10);
    if (importParsedElements[idx]) selected.push(importParsedElements[idx]);
  });

  if (!selected.length) { notifyImport('No elements selected.', 'error'); return; }

  const btn = document.getElementById('btn-import-confirm');
  btn.disabled = true;
  btn.textContent = 'Importing\u2026';
  try {
    const res = await fetch('/import/fhir-questionnaire/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selected),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(err.detail || res.statusText);
    }
    const result = await res.json();
    let msg = `Imported ${result.created} element(s).`;
    if (result.skipped.length) {
      msg += ` Skipped ${result.skipped.length} (duplicate identifier).`;
    }
    notifyImport(msg);
    loadElements();
    importPreview.classList.add('hidden');
    importMeta.classList.add('hidden');
    importParsedElements = [];
    importFile.value = '';
  } catch (err) {
    notifyImport('Import failed: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Import selected';
  }
});

// ── Init ───────────────────────────────────────────────────────────────────
buildColPicker();
(async () => {
  await loadConfigs();
  await loadElements();
})();
