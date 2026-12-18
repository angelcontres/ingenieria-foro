const urlParams = new URLSearchParams(window.location.search);
let currentDevice = urlParams.get('device') || 'tablet-01';
let simulatedOffline = false;
let dbInstance = null;
let editingOrder = null;
let lastFocusedEl = null;
let activeConflicts = [];

// DOM References
const deviceSelect = document.getElementById('deviceSelect');
const modeSelect = document.getElementById('modeSelect');
const offlineToggle = document.getElementById('offlineToggle');
const failRateRange = document.getElementById('failRateRange');
const failRateLabel = document.getElementById('failRateLabel');

const netBadge = document.getElementById('netBadge');
const netBadgeText = document.getElementById('netBadgeText');
const queueBadge = document.getElementById('queueBadge');
const storageBadge = document.getElementById('storageBadge');
const deviceLabel = document.getElementById('deviceLabel');

const kpiTotal = document.getElementById('kpiTotal');
const kpiActive = document.getElementById('kpiActive');
const kpiDone = document.getElementById('kpiDone');
const kpiOutbox = document.getElementById('kpiOutbox');

const navOrdersCount = document.getElementById('navOrdersCount');
const navConflictsLink = document.getElementById('navConflictsLink');
const navConflictsCount = document.getElementById('navConflictsCount');

const searchInput = document.getElementById('searchInput');
const statusFilter = document.getElementById('statusFilter');
const ordersList = document.getElementById('ordersList');
const outboxList = document.getElementById('outboxList');
const logBox = document.getElementById('logBox');

const conflictsSection = document.getElementById('conflictsSection');
const conflictsList = document.getElementById('conflictsList');

const floatingOutboxBtn = document.getElementById('floatingOutboxBtn');
const floatingOutboxCount = document.getElementById('floatingOutboxCount');
const mobileOutboxBtn = document.getElementById('mobileOutboxBtn');
const mobileOutboxCount = document.getElementById('mobileOutboxCount');
const drawerOutboxCount = document.getElementById('drawerOutboxCount');

const outboxDrawer = document.getElementById('outboxDrawer');
const drawerTabOutbox = document.getElementById('drawerTabOutbox');
const drawerTabLog = document.getElementById('drawerTabLog');
const drawerPanelOutbox = document.getElementById('drawerPanelOutbox');
const drawerPanelLog = document.getElementById('drawerPanelLog');

const editDialog = document.getElementById('editDialog');
const editForm = document.getElementById('editForm');
const editDialogTitle = document.getElementById('editDialogTitle');
const editDialogSubtitle = document.getElementById('editDialogSubtitle');
const editStatusInput = document.getElementById('editStatusInput');
const editDiagnosisInput = document.getElementById('editDiagnosisInput');
const editPartsInput = document.getElementById('editPartsInput');
const editNotesInput = document.getElementById('editNotesInput');

const tabletDialog = document.getElementById('tabletDialog');
const tabletForm = document.getElementById('tabletForm');
const customTabletInput = document.getElementById('customTabletInput');
const resetDialog = document.getElementById('resetDialog');
const toastRegion = document.getElementById('toastRegion');

const STATUS_LABELS = {
  pendiente: 'Pendiente',
  en_progreso: 'En progreso',
  completada: 'Completada',
};

function ensureDeviceOption(deviceId) {
  const exists = Array.from(deviceSelect.options).some((opt) => opt.value === deviceId);
  if (!exists) {
    const opt = document.createElement('option');
    opt.value = deviceId;
    opt.textContent = `${deviceId} (Técnico)`;
    deviceSelect.appendChild(opt);
  }
  deviceSelect.value = deviceId;
  deviceLabel.textContent = deviceId;
}

ensureDeviceOption(currentDevice);

function showToast(message) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  toastRegion.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3200);
}

function log(msg) {
  const time = new Date().toLocaleTimeString();
  const div = document.createElement('div');
  div.className = 'log-entry';
  div.textContent = `[${time}] ${msg}`;
  logBox.prepend(div);
}

function isOffline() {
  return simulatedOffline || !navigator.onLine;
}

function updateNetworkUI() {
  if (isOffline()) {
    netBadgeText.textContent = simulatedOffline ? 'OFFLINE (Simulado)' : 'OFFLINE (Sin red)';
    netBadge.className = 'badge badge-offline';
  } else {
    netBadgeText.textContent = 'ONLINE';
    netBadge.className = 'badge badge-online';
  }
}

function openDeviceDB(deviceId) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(`tecniruta_${deviceId}`, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('orders')) {
        db.createObjectStore('orders', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'opId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = dbInstance.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = dbInstance.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function idbDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = dbInstance.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function idbClear(storeName) {
  return new Promise((resolve, reject) => {
    const tx = dbInstance.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function updateStorageEstimate() {
  if (navigator.storage && navigator.storage.estimate) {
    const est = await navigator.storage.estimate();
    const usedKB = ((est.usage || 0) / 1024).toFixed(1);
    const quotaMB = ((est.quota || 0) / (1024 * 1024)).toFixed(0);
    storageBadge.textContent = `Uso local: ${usedKB} KB / ${quotaMB} MB`;
  }
}

function createTextEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  return el;
}

function renderOutbox(outbox) {
  outboxList.innerHTML = '';
  if (outbox.length === 0) {
    outboxList.appendChild(
      createTextEl('div', 'empty-state', 'No hay operaciones pendientes en la cola Outbox.')
    );
    return;
  }

  outbox
    .slice()
    .sort((a, b) => (b.clientTimestamp || '').localeCompare(a.clientTimestamp || ''))
    .forEach((op) => {
      const card = document.createElement('article');
      card.className = 'outbox-card';

      const head = document.createElement('div');
      head.className = 'outbox-card-head';
      head.appendChild(createTextEl('span', '', `${op.type.toUpperCase()} · ${op.orderId}`));
      head.appendChild(createTextEl('span', '', `Base v${op.baseVersion ?? 1}`));
      card.appendChild(head);

      card.appendChild(createTextEl('div', 'order-meta', `opId: ${op.opId}`));
      if (op.payload && op.payload.status) {
        card.appendChild(
          createTextEl('div', '', `Estado: ${STATUS_LABELS[op.payload.status] || op.payload.status}`)
        );
      }
      if (op.payload && op.payload.diagnosis) {
        card.appendChild(createTextEl('div', '', `Diagnóstico: ${op.payload.diagnosis}`));
      }
      outboxList.appendChild(card);
    });
}

function renderOrders(orders) {
  const query = searchInput.value.trim().toLowerCase();
  const statusVal = statusFilter.value;

  const filtered = orders
    .filter((o) => {
      if (statusVal !== 'all' && o.status !== statusVal) return false;
      if (!query) return true;
      const haystack = `${o.id} ${o.client} ${o.equipment} ${o.diagnosis || ''}`.toLowerCase();
      return haystack.includes(query);
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  ordersList.innerHTML = '';

  if (filtered.length === 0) {
    ordersList.appendChild(
      createTextEl('div', 'empty-state', 'No hay órdenes que coincidan con el filtro actual.')
    );
    return;
  }

  filtered.forEach((o) => {
    const card = document.createElement('article');
    card.className = 'order-item';

    const header = document.createElement('div');
    header.className = 'order-header';

    const titleWrap = document.createElement('div');
    titleWrap.appendChild(createTextEl('div', 'order-id', o.id));
    titleWrap.appendChild(createTextEl('div', 'order-client', o.client));

    header.appendChild(titleWrap);
    header.appendChild(createTextEl('span', 'order-version', `v${o.version}`));
    card.appendChild(header);

    const statusBadge = createTextEl(
      'span',
      `status-pill status-${o.status}`,
      STATUS_LABELS[o.status] || o.status
    );
    card.appendChild(statusBadge);

    card.appendChild(createTextEl('p', 'order-detail', `Equipo: ${o.equipment}`));
    card.appendChild(
      createTextEl('p', 'order-detail', `Diagnóstico: ${o.diagnosis || 'Sin diagnóstico'}`)
    );
    card.appendChild(
      createTextEl('p', 'order-detail', `Repuestos: ${o.parts || 'Ninguno'}`)
    );
    if (o.notes) {
      card.appendChild(createTextEl('p', 'order-meta', `Notas: ${o.notes}`));
    }
    card.appendChild(createTextEl('div', 'order-meta', `Última edición: ${o.updatedBy}`));

    const footer = document.createElement('div');
    footer.className = 'order-footer';
    const editBtn = createTextEl('button', 'btn btn-secondary btn-sm btn-block', 'Editar orden');
    editBtn.type = 'button';
    editBtn.setAttribute('aria-label', `Editar orden ${o.id} de ${o.client}`);
    editBtn.addEventListener('click', (e) => openEditDialog(o, e.currentTarget));
    footer.appendChild(editBtn);
    card.appendChild(footer);

    ordersList.appendChild(card);
  });
}

async function render() {
  const [orders, outbox] = await Promise.all([idbGetAll('orders'), idbGetAll('outbox')]);

  const activeCount = orders.filter((o) => o.status !== 'completada').length;
  const doneCount = orders.filter((o) => o.status === 'completada').length;

  kpiTotal.textContent = orders.length;
  kpiActive.textContent = activeCount;
  kpiDone.textContent = doneCount;
  kpiOutbox.textContent = outbox.length;

  navOrdersCount.textContent = orders.length;
  queueBadge.textContent = `Cola: ${outbox.length} pendientes`;
  floatingOutboxCount.textContent = outbox.length;
  mobileOutboxCount.textContent = outbox.length;
  drawerOutboxCount.textContent = outbox.length;

  floatingOutboxBtn.classList.toggle('has-pending', outbox.length > 0);

  renderOrders(orders);
  renderOutbox(outbox);
  await updateStorageEstimate();
}

function openDialogWithFocus(dialog, triggerEl) {
  lastFocusedEl = triggerEl || document.activeElement;
  dialog.showModal();
}

function closeDialogAndRestore(dialog) {
  dialog.close();
  if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
    lastFocusedEl.focus();
  }
}

function openEditDialog(order, triggerEl) {
  editingOrder = order;
  editDialogTitle.textContent = `Editar ${order.id}`;
  editDialogSubtitle.textContent = `${order.client} · ${order.equipment} (v${order.version})`;
  editStatusInput.value = order.status || 'pendiente';
  editDiagnosisInput.value = order.diagnosis || '';
  editPartsInput.value = order.parts || '';
  editNotesInput.value = order.notes || '';
  openDialogWithFocus(editDialog, triggerEl);
  editStatusInput.focus();
}

editForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!editingOrder) return;

  const updated = {
    ...editingOrder,
    status: editStatusInput.value,
    diagnosis: editDiagnosisInput.value.trim(),
    parts: editPartsInput.value.trim(),
    notes: editNotesInput.value.trim(),
    updatedAt: new Date().toISOString(),
    updatedBy: currentDevice,
  };

  await idbPut('orders', updated);
  await idbPut('outbox', {
    opId: crypto.randomUUID(),
    type: 'update',
    orderId: editingOrder.id,
    baseVersion: editingOrder.version,
    clientTimestamp: updated.updatedAt,
    payload: {
      status: updated.status,
      diagnosis: updated.diagnosis,
      parts: updated.parts,
      notes: updated.notes,
    },
  });

  log(`Orden ${editingOrder.id} editada localmente (en cola outbox).`);
  showToast(`Orden ${editingOrder.id} guardada en IndexedDB`);
  editingOrder = null;
  closeDialogAndRestore(editDialog);
  await render();
});

document.getElementById('closeEditDialogBtn').addEventListener('click', () => closeDialogAndRestore(editDialog));
document.getElementById('cancelEditBtn').addEventListener('click', () => closeDialogAndRestore(editDialog));

function renderConflicts(conflicts) {
  activeConflicts = conflicts || [];
  const count = activeConflicts.length;

  navConflictsCount.textContent = count;
  navConflictsLink.classList.toggle('hidden', count === 0);

  if (count === 0) {
    conflictsSection.classList.add('hidden');
    conflictsList.innerHTML = '';
    return;
  }

  conflictsSection.classList.remove('hidden');
  conflictsList.innerHTML = '';

  const mergeFields = [
    { key: 'status', label: 'Estado' },
    { key: 'diagnosis', label: 'Diagnóstico' },
    { key: 'parts', label: 'Repuestos' },
    { key: 'notes', label: 'Notas' },
  ];

  activeConflicts.forEach((c, idx) => {
    const item = document.createElement('article');
    item.className = 'conflict-item';

    const head = document.createElement('div');
    head.className = 'conflict-head';
    head.appendChild(
      createTextEl('strong', '', `Orden ${c.orderId} · Base local v${c.baseVersion} vs Servidor v${c.serverVersion}`)
    );

    const quickBtns = document.createElement('div');
    quickBtns.className = 'actions-group';
    const allServerBtn = createTextEl('button', 'btn btn-secondary btn-sm', 'Elegir todo Servidor');
    allServerBtn.type = 'button';
    const allLocalBtn = createTextEl('button', 'btn btn-secondary btn-sm', 'Elegir todo Local');
    allLocalBtn.type = 'button';
    quickBtns.append(allServerBtn, allLocalBtn);
    head.appendChild(quickBtns);
    item.appendChild(head);

    const mergeGrid = document.createElement('div');
    mergeGrid.className = 'merge-grid';

    mergeFields.forEach((field) => {
      const serverVal = c.serverOrder[field.key] ?? '';
      const localVal = c.clientPayload[field.key] ?? serverVal;

      const row = document.createElement('div');
      row.className = 'merge-row';
      row.appendChild(createTextEl('div', 'merge-field-name', field.label));

      const radioName = `merge-${idx}-${field.key}`;

      const makeChoice = (source, metaLabel, value, checked) => {
        const label = document.createElement('label');
        label.className = 'merge-choice';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = radioName;
        input.value = source;
        input.checked = checked;
        const textWrap = document.createElement('div');
        textWrap.appendChild(createTextEl('span', 'merge-choice-meta', metaLabel));
        textWrap.appendChild(
          createTextEl('span', '', value ? String(value) : '(vacío)')
        );
        label.append(input, textWrap);
        return label;
      };

      row.appendChild(
        makeChoice('server', `Servidor (${c.serverOrder.updatedBy})`, serverVal, false)
      );
      row.appendChild(
        makeChoice('local', `Tu versión (${c.deviceId})`, localVal, true)
      );
      mergeGrid.appendChild(row);
    });

    item.appendChild(mergeGrid);

    allServerBtn.addEventListener('click', () => {
      item.querySelectorAll('input[value="server"]').forEach((r) => { r.checked = true; });
    });
    allLocalBtn.addEventListener('click', () => {
      item.querySelectorAll('input[value="local"]').forEach((r) => { r.checked = true; });
    });

    const footer = document.createElement('div');
    footer.className = 'actions-group';
    const applyBtn = createTextEl('button', 'btn btn-primary', `Aplicar resolución (Forzar v${c.serverVersion + 1})`);
    applyBtn.type = 'button';
    applyBtn.addEventListener('click', async () => {
      const mergedPayload = {};
      mergeFields.forEach((field) => {
        const selected = item.querySelector(`input[name="merge-${idx}-${field.key}"]:checked`);
        const useServer = selected && selected.value === 'server';
        const serverVal = c.serverOrder[field.key] ?? '';
        const localVal = c.clientPayload[field.key] ?? serverVal;
        mergedPayload[field.key] = useServer ? serverVal : localVal;
      });

      await idbPut('outbox', {
        opId: crypto.randomUUID(),
        type: 'update',
        orderId: c.orderId,
        baseVersion: c.serverVersion,
        clientTimestamp: new Date().toISOString(),
        payload: mergedPayload,
      });
      await idbDelete('outbox', c.opId);
      log(`Conflicto ${c.orderId} resuelto mediante merge campo por campo.`);
      showToast(`Conflicto ${c.orderId} resuelto`);
      renderConflicts(activeConflicts.filter((x) => x.opId !== c.opId));
      await syncNow();
    });

    footer.appendChild(applyBtn);
    item.appendChild(footer);
    conflictsList.appendChild(item);
  });
}

async function pullFromServer() {
  if (isOffline()) return;
  try {
    const res = await fetch('/api/orders');
    if (!res.ok) return;
    const data = await res.json();
    modeSelect.value = data.mode;
    if (typeof data.failRate === 'number') {
      const pct = Math.round(data.failRate * 100);
      failRateRange.value = String(pct);
      failRateLabel.textContent = `${pct}%`;
    }
    for (const order of data.orders) {
      await idbPut('orders', order);
    }
    await render();
  } catch {
    log('No se pudo contactar al servidor al descargar estado inicial.');
  }
}

async function syncNow() {
  if (isOffline()) {
    log('Sin conexión: las operaciones permanecen seguras en IndexedDB.');
    showToast('Offline: cambios seguros en tu dispositivo');
    return;
  }
  const outbox = await idbGetAll('outbox');
  if (outbox.length === 0) {
    await pullFromServer();
    log('Cola vacía. Estado actualizado desde el servidor.');
    showToast('Estado sincronizado con el servidor');
    return;
  }

  try {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: currentDevice, operations: outbox }),
    });
    const data = await res.json();

    if (res.status === 503) {
      log('Error 503 del servidor (red rural inestable). Se reintentará luego.');
      showToast('Red inestable (503): operaciones retenidas en Outbox');
      return;
    }

    for (const item of [...(data.applied || []), ...(data.duplicates || [])]) {
      await idbDelete('outbox', item.opId);
    }

    if (data.silentOverwrites > 0) {
      log(`ALERTA LWW: ${data.silentOverwrites} cambio(s) sobrescritos silenciosamente.`);
      showToast(`LWW: ${data.silentOverwrites} sobrescritura(s) silenciosa(s)`);
    }

    if (data.conflicts && data.conflicts.length > 0) {
      log(`CONFLICTO 409: ${data.conflicts.length} orden(es) requieren resolución manual.`);
      showToast(`Conflicto 409 detectado en ${data.conflicts.length} orden(es)`);
      renderConflicts(data.conflicts);
      conflictsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      renderConflicts([]);
      log(`Sincronización exitosa: ${data.applied.length} aplicadas, ${data.duplicates.length} duplicadas ignoradas.`);
      showToast(`Sincronizadas ${data.applied.length} operación(es)`);
    }

    await pullFromServer();
  } catch {
    log('Fallo de red durante sincronización. Operaciones retenidas en cola.');
    showToast('Fallo de red: operaciones seguras en Outbox');
  }
}

// Create new order form
document.getElementById('orderForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const clientInput = document.getElementById('clientInput');
  const equipmentInput = document.getElementById('equipmentInput');
  const formError = document.getElementById('formError');

  const client = clientInput.value.trim();
  const equipment = equipmentInput.value.trim();

  if (!client || !equipment) {
    formError.textContent = 'Por favor completa los campos obligatorios: Cliente y Equipo.';
    formError.classList.remove('hidden');
    if (!client) clientInput.focus();
    else equipmentInput.focus();
    return;
  }

  formError.classList.add('hidden');
  const id = `ORD-${Date.now().toString().slice(-4)}`;
  const now = new Date().toISOString();
  const order = {
    id,
    client,
    equipment,
    diagnosis: document.getElementById('diagnosisInput').value.trim(),
    parts: document.getElementById('partsInput').value.trim(),
    notes: document.getElementById('notesInput').value.trim(),
    status: 'pendiente',
    version: 1,
    updatedAt: now,
    updatedBy: currentDevice,
  };

  await idbPut('orders', order);
  await idbPut('outbox', {
    opId: crypto.randomUUID(),
    type: 'create',
    orderId: id,
    baseVersion: 1,
    clientTimestamp: now,
    payload: order,
  });

  e.target.reset();
  log(`Orden ${id} creada localmente en IndexedDB.`);
  showToast(`Orden ${id} guardada localmente`);
  await render();
});

// Filters
searchInput.addEventListener('input', render);
statusFilter.addEventListener('change', render);

// Controls
deviceSelect.addEventListener('change', async () => {
  currentDevice = deviceSelect.value;
  deviceLabel.textContent = currentDevice;
  dbInstance = await openDeviceDB(currentDevice);
  log(`Cambiado a dispositivo ${currentDevice}.`);
  showToast(`Dispositivo activo: ${currentDevice}`);
  await pullFromServer();
  await render();
});

modeSelect.addEventListener('change', async () => {
  if (isOffline()) {
    log('Conéctate para cambiar la estrategia del servidor.');
    showToast('Conéctate para cambiar la estrategia');
    return;
  }
  await fetch('/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: modeSelect.value }),
  });
  log(`Estrategia del servidor cambiada a: ${modeSelect.value.toUpperCase()}`);
  showToast(`Estrategia: ${modeSelect.value.toUpperCase()}`);
});

failRateRange.addEventListener('input', () => {
  failRateLabel.textContent = `${failRateRange.value}%`;
});

failRateRange.addEventListener('change', async () => {
  const rate = Number(failRateRange.value) / 100;
  if (isOffline()) {
    log('Conéctate para configurar la tasa de fallos del servidor.');
    return;
  }
  await fetch('/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ failRate: rate }),
  });
  log(`Inestabilidad de red configurada al ${failRateRange.value}%.`);
});

offlineToggle.addEventListener('change', async () => {
  simulatedOffline = offlineToggle.checked;
  updateNetworkUI();
  log(simulatedOffline ? 'Modo Offline simulado ACTIVADO.' : 'Modo Offline simulado DESACTIVADO.');
  showToast(simulatedOffline ? 'Modo Offline activado' : 'Conexión restaurada');
  if (!isOffline()) {
    await syncNow();
  }
});

document.getElementById('syncBtn').addEventListener('click', syncNow);
document.getElementById('drawerSyncBtn').addEventListener('click', syncNow);
document.getElementById('clearLogBtn').addEventListener('click', () => {
  logBox.innerHTML = '';
  log('Bitácora limpiada.');
});

document.getElementById('exportBtn').addEventListener('click', async () => {
  const [orders, outbox] = await Promise.all([idbGetAll('orders'), idbGetAll('outbox')]);
  const blob = new Blob([JSON.stringify({ device: currentDevice, orders, outbox }, null, 2)], {
    type: 'application/json',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `respaldo-${currentDevice}.json`;
  a.click();
  log('Respaldo local JSON exportado.');
  showToast('Respaldo JSON descargado');
});

// Reset Confirmation Dialog
document.getElementById('resetBtn').addEventListener('click', (e) => {
  openDialogWithFocus(resetDialog, e.currentTarget);
});
document.getElementById('closeResetDialogBtn').addEventListener('click', () => closeDialogAndRestore(resetDialog));
document.getElementById('cancelResetBtn').addEventListener('click', () => closeDialogAndRestore(resetDialog));
document.getElementById('confirmResetBtn').addEventListener('click', async () => {
  if (!isOffline()) {
    await fetch('/api/reset', { method: 'POST' });
  }
  await idbClear('orders');
  await idbClear('outbox');
  renderConflicts([]);
  closeDialogAndRestore(resetDialog);
  await pullFromServer();
  await render();
  log('Base de datos reiniciada.');
  showToast('Base de datos reiniciada');
});

// Custom Multi-Tablet Dialog
document.getElementById('openCustomTabletBtn').addEventListener('click', (e) => {
  openDialogWithFocus(tabletDialog, e.currentTarget);
  customTabletInput.focus();
});
document.getElementById('closeTabletDialogBtn').addEventListener('click', () => closeDialogAndRestore(tabletDialog));
document.getElementById('cancelTabletBtn').addEventListener('click', () => closeDialogAndRestore(tabletDialog));
tabletForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const id = customTabletInput.value.trim();
  if (!id) return;
  window.open(`?device=${encodeURIComponent(id)}`, '_blank', 'noopener');
  closeDialogAndRestore(tabletDialog);
});

// Floating Outbox & Bitácora Drawer
function openOutboxDrawer(triggerEl) {
  floatingOutboxBtn.setAttribute('aria-expanded', 'true');
  openDialogWithFocus(outboxDrawer, triggerEl);
}
function closeOutboxDrawer() {
  floatingOutboxBtn.setAttribute('aria-expanded', 'false');
  closeDialogAndRestore(outboxDrawer);
}

floatingOutboxBtn.addEventListener('click', () => openOutboxDrawer(floatingOutboxBtn));
mobileOutboxBtn.addEventListener('click', () => openOutboxDrawer(mobileOutboxBtn));
document.getElementById('closeDrawerBtn').addEventListener('click', closeOutboxDrawer);
outboxDrawer.addEventListener('close', () => {
  floatingOutboxBtn.setAttribute('aria-expanded', 'false');
});

function switchDrawerTab(tab) {
  const isOutbox = tab === 'outbox';
  drawerTabOutbox.classList.toggle('is-active', isOutbox);
  drawerTabOutbox.setAttribute('aria-selected', String(isOutbox));
  drawerTabLog.classList.toggle('is-active', !isOutbox);
  drawerTabLog.setAttribute('aria-selected', String(!isOutbox));

  drawerPanelOutbox.classList.toggle('hidden', !isOutbox);
  drawerPanelOutbox.hidden = !isOutbox;
  drawerPanelLog.classList.toggle('hidden', isOutbox);
  drawerPanelLog.hidden = isOutbox;
}

drawerTabOutbox.addEventListener('click', () => switchDrawerTab('outbox'));
drawerTabLog.addEventListener('click', () => switchDrawerTab('log'));

// Sidebar & Mobile active link state
document.querySelectorAll('.nav-link, .mobile-nav-item[data-nav]').forEach((link) => {
  link.addEventListener('click', () => {
    const target = link.dataset.nav;
    document.querySelectorAll('.nav-link, .mobile-nav-item[data-nav]').forEach((el) => {
      const match = el.dataset.nav === target;
      el.classList.toggle('is-active', match);
      if (match) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
  });
});

window.addEventListener('online', () => {
  updateNetworkUI();
  syncNow();
});
window.addEventListener('offline', updateNetworkUI);

(async function init() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  dbInstance = await openDeviceDB(currentDevice);
  updateNetworkUI();
  await pullFromServer();
  await render();
  log(`App lista en dispositivo ${currentDevice}.`);
})();
