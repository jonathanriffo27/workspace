import { appState, notify } from '../../store.js';
import { getCategoryLabel } from '../../utils/formatting.js';
import { sortComprasItems } from '../../utils/sorting.js';
import { renderActionInput } from '../components/helpers.js';
import { showToast } from '../components/toast.js';
import { showModal } from '../components/modal.js';
import { handlePressStart, handlePressEnd, handlePressMove } from '../components/titleEditor.js';
import { addItem, deleteItem, toggleCompleted, updateTitle, updateItemField, reorderItem, addLista, renameLista, deleteLista } from '../../services/dataService.js';
import { handleSelectionStart, handleSelectionEnd, renderSelectionBar, clearSelection, isSelectionActive, removeFromSelection, toggleSelection, handleClickOutside, handleSelectionMove } from '../components/multiSelect.js';
import { initSortable } from '../components/sortable.js';

let pressTimer = { value: null };
let categoryPressTimer = null;
let categoryStartX = 0;
let categoryStartY = 0;
let chipPressTimer = null;
let chipStartX = 0;
let chipStartY = 0;


export function renderComprasSection() {
  const section = document.getElementById('compras-section');
  if (!section) return;

  const { items, filters } = appState.compras;
  const { items: listas, activeListId } = appState.listas;

  // Filter logic: por categoría y por lista activa
  const inActiveList = (item) => (activeListId === null ? !item.listId : item.listId === activeListId);
  const filtered = items.filter(inActiveList).filter(item => filters.length > 0 ? filters.includes(item.categoria) : true);
  const inListItems = items.filter(inActiveList);
  const sorted = sortComprasItems(filtered);

  const counts = {
    supermercado: inListItems.filter(i => i.categoria === 'supermercado').length,
    internet: inListItems.filter(i => i.categoria === 'internet').length,
    farmacia: inListItems.filter(i => i.categoria === 'farmacia').length
  };

  const CATEGORIES = ['supermercado', 'internet', 'farmacia'];

  const showEmpty = sorted.length === 0;
  const emptyTitle = filters.length > 0 ? 'Sin resultados' : 'Lista vacía';
  const emptyText = filters.length > 0
    ? 'No hay productos en ' + getCategoryLabel(filters[0])
    : 'Añade productos a tu lista de compras';
  
  section.innerHTML = `
    <div class="list-selector" id="compras-list-selector">
      <div class="list-chip ${activeListId === null ? 'active' : ''}" data-list-id="null" data-list-name="Sin lista">
        <span>Sin lista</span>
        <span class="list-chip-count">${items.filter(i => !i.listId).length}</span>
      </div>
      ${listas.map(lista => `
        <div class="list-chip ${activeListId === lista.id ? 'active' : ''}" data-list-id="${lista.id}" data-list-name="${lista.nombre}">
          <span></span>
          <span class="list-chip-count">${items.filter(i => i.listId === lista.id).length}</span>
        </div>
      `).join('')}
      <div class="list-chip list-chip-add" id="compras-add-list-chip" title="Crear nueva lista">+</div>
    </div>

    <div class="stats-bar">
      ${CATEGORIES.map(cat => `
        <div class="stat-item ${filters.includes(cat) ? 'active' : ''}" data-filter="${cat}">
          <span class="stat-value">${counts[cat]}</span>
          <span class="stat-label">${getCategoryLabel(cat)}</span>
        </div>
      `).join('')}
    </div>

    <div class="input-wrapper">
      ${renderActionInput('compras-input', 'Escribe un nuevo producto...')}
    </div>

    <div class="items-list" id="compras-list">
      ${appState.compras.loading && sorted.length === 0 ? `
        <div class="item-card skeleton-card">
          <div class="skeleton-checkbox"></div>
          <div class="skeleton-content"><div class="skeleton-text"></div><div class="skeleton-badge"></div></div>
        </div>
        <div class="item-card skeleton-card">
          <div class="skeleton-checkbox"></div>
          <div class="skeleton-content"><div class="skeleton-text"></div><div class="skeleton-badge"></div></div>
        </div>
        <div class="item-card skeleton-card">
          <div class="skeleton-checkbox"></div>
          <div class="skeleton-content"><div class="skeleton-text"></div><div class="skeleton-badge"></div></div>
        </div>
      ` : ''}
      ${showEmpty && !(appState.compras.loading && sorted.length === 0) ? `
        <div class="empty-state">
          <div class="empty-icon">
            <svg viewBox="0 0 24 24" width="48" height="48" stroke="currentColor" stroke-width="1.5" fill="none"><path d="M3 3h18v18H3zM9 21V9h6v12M9 9h6M9 9v0M15 9v0" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </div>
          <h3 class="empty-title">${emptyTitle}</h3>
          <p class="empty-text">${emptyText}</p>
        </div>
      ` : ''}
    </div>
  `;

  // Establecer nombres de listas de forma segura (textContent evita XSS)
  section.querySelectorAll('#compras-list-selector .list-chip[data-list-id]').forEach(chip => {
    const id = chip.dataset.listId;
    if (id === 'null') return;
    const lista = listas.find(l => l.id === id);
    if (lista) chip.querySelector('span').textContent = lista.nombre;
  });

  if (sorted.length > 0) {
    const list = section.querySelector('#compras-list');

    sorted.forEach(item => {
      const card = document.createElement('div');
      const noAnimateClass = appState.compras.hasRendered ? 'no-animate' : '';
      card.className = `item-card ${item.completado ? 'completed' : ''} ${noAnimateClass}`.trim();
      card.dataset.id = item.id;
      card.innerHTML = `
        <div class="drag-handle" title="Arrastrar para ordenar">
          <svg viewBox="0 0 24 24" width="16" height="16">
            <circle cx="9" cy="5" r="1.5" fill="currentColor"/>
            <circle cx="9" cy="12" r="1.5" fill="currentColor"/>
            <circle cx="9" cy="19" r="1.5" fill="currentColor"/>
            <circle cx="15" cy="5" r="1.5" fill="currentColor"/>
            <circle cx="15" cy="12" r="1.5" fill="currentColor"/>
            <circle cx="15" cy="19" r="1.5" fill="currentColor"/>
          </svg>
        </div>
        <div class="checkbox-hitbox" data-id="${item.id}">
          <div class="checkbox ${item.completado ? 'checked' : ''}">
            <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"></polyline></svg>
          </div>
        </div>
        <div class="item-content">
          <div class="item-row">
            <span class="item-text"></span>
            <div class="item-actions-group">
              <span class="badge badge-categoria" data-id="${item.id}" data-category="${item.categoria}" title="Mantén presionado para cambiar">${getCategoryLabel(item.categoria)}</span>
              <button class="btn-icon priority-toggle-btn ${item.prioridad ? 'active' : ''}" data-id="${item.id}" title="${item.prioridad ? 'Quitar prioridad' : 'Destacar'}">
                <svg viewBox="0 0 24 24" fill="${item.prioridad ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
              </button>
              <button class="btn-icon delete-btn" data-id="${item.id}" title="Eliminar producto">
                <svg viewBox="0 0 24 24"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
          </div>
        </div>
      `;

      // Safely set user-provided content
      card.querySelector('.item-text').textContent = item.nombre || '';

      list.appendChild(card);
    });

    if (appState.compras.hasMore) {
      const loadMoreContainer = document.createElement('div');
      loadMoreContainer.style.cssText = 'display: flex; justify-content: center; padding: 16px 0 32px;';
      loadMoreContainer.innerHTML = `
        <button id="compras-load-more-btn" class="modal-btn secondary" style="width: 100%; max-width: 200px;">Cargar más</button>
      `;
      list.appendChild(loadMoreContainer);
    }
  }

  // After rendering, mark section as rendered to skip animations on subsequent visits
  if (!appState.compras.hasRendered) {
    appState.compras.hasRendered = true;
  }

  // Initialize gesture reordering
  initSortable('compras-list', 'compras', () => {
    const { items, filters } = appState.compras;
    const filtered = filters.length > 0 ? items.filter(item => filters.includes(item.categoria)) : items;
    return sortComprasItems(filtered);
  });

  attachComprasEvents();
}

function attachComprasEvents() {
  const section = document.getElementById('compras-section');
  const input = document.getElementById('compras-input');
  const addBtn = document.getElementById('compras-input-btn');
  const list = document.getElementById('compras-list');
  const statsBar = section.querySelector('.stats-bar');

  const handleAdd = async () => {
    const nombre = input.value.trim();
    if (!nombre) return;
    const categoria = appState.compras.filters.length > 0 ? appState.compras.filters[0] : 'supermercado';
    const listId = appState.listas.activeListId ?? null;
    if (await addItem('compras', { nombre, categoria, prioridad: false, completado: false, listId })) {
        // Limpiar input y re-renderizar para mostrar el item recién añadido.
        // El subscribe global se salta mientras hay foco en el input, así
        // que forzamos el render aquí. Tras el render, restauramos el foco
        // en el input recién creado para que el usuario pueda seguir
        // añadiendo ítems sin tocar la pantalla.
        input.value = '';
        renderComprasSection();
        const newInput = document.getElementById('compras-input');
        if (newInput) newInput.focus();
        showToast('Producto añadido', 'success');
    }
  };

  addBtn.addEventListener('click', handleAdd);
  input.addEventListener('keypress', (e) => { if (e.key === 'Enter') handleAdd(); });

  // --- Selector de listas personalizadas ---
  const listSelector = section.querySelector('#compras-list-selector');

  listSelector.addEventListener('click', (e) => {
    const addChip = e.target.closest('#compras-add-list-chip');
    if (addChip) { createListModal(); return; }
    const chip = e.target.closest('.list-chip[data-list-id]');
    if (chip) {
      const id = chip.dataset.listId;
      appState.listas.activeListId = id === 'null' ? null : id;
      renderComprasSection();
    }
  });

  // Long-press en chip para gestionar (renombrar / eliminar)
  const handleChipPressStart = (e) => {
    const touch = e.touches ? e.touches[0] : e;
    const chip = e.target.closest('.list-chip[data-list-id]');
    if (!chip) return;
    chipStartX = touch.clientX;
    chipStartY = touch.clientY;
    const id = chip.dataset.listId;
    const name = chip.dataset.listName;
    chipPressTimer = setTimeout(() => manageListModal(id, name), 600);
  };
  const handleChipPressMove = (e) => {
    if (!chipPressTimer) return;
    const touch = e.touches ? e.touches[0] : e;
    if (Math.abs(touch.clientX - chipStartX) > 8 || Math.abs(touch.clientY - chipStartY) > 8) {
      clearTimeout(chipPressTimer); chipPressTimer = null;
    }
  };
  listSelector.addEventListener('mousedown', handleChipPressStart);
  listSelector.addEventListener('touchstart', handleChipPressStart, { passive: true });
  listSelector.addEventListener('mousemove', handleChipPressMove);
  listSelector.addEventListener('touchmove', handleChipPressMove, { passive: true });
  listSelector.addEventListener('mouseup', () => { clearTimeout(chipPressTimer); chipPressTimer = null; });
  listSelector.addEventListener('mouseleave', () => { clearTimeout(chipPressTimer); chipPressTimer = null; });
  listSelector.addEventListener('touchend', () => { clearTimeout(chipPressTimer); chipPressTimer = null; });

  const loadMoreBtn = document.getElementById('compras-load-more-btn');
  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', async () => {
      const { loadMoreItems } = await import('../../services/firebaseSync.js');
      loadMoreItems('compras');
    });
  }

  list.addEventListener('click', async (e) => {
    const checkbox = e.target.closest('.checkbox-hitbox');
    const deleteBtn = e.target.closest('.delete-btn');
    const priorityToggleBtn = e.target.closest('.priority-toggle-btn');
    const card = e.target.closest('.item-card');

    // Handle click selection when in selection mode
    if (appState.compras.selectedItems.size > 0 && card) {
      const id = card.dataset.id;
      toggleSelection('compras', id);
      return;
    }

    if (priorityToggleBtn) {
      const id = priorityToggleBtn.dataset.id;
      const item = appState.compras.items.find(i => i.id === id);
      if (item) {
        if (await updateItemField(id, 'compras', 'prioridad', !item.prioridad)) {
          showToast('Prioridad actualizada', 'success');
        }
      }
    }

    if (checkbox) {
      const id = checkbox.dataset.id;
      const item = appState.compras.items.find(i => i.id === id);
      if (item) toggleCompleted(id, 'compras', item.completado);
    }

    if (deleteBtn) {
      const id = deleteBtn.dataset.id;
      showModal('Eliminar producto', '<p>¿Estás seguro de que quieres eliminar este producto?</p>', [
        { label: 'Cancelar', action: 'cancel', primary: false },
        { label: 'Eliminar', action: 'delete', primary: true }
      ], (action) => {
        if (action === 'delete') {
          deleteItem(id, 'compras');
          removeFromSelection('compras', id);
        }
      });
    }
  });


  statsBar.addEventListener('click', (e) => {
    const statItem = e.target.closest('.stat-item');
    if (statItem) {
      const filter = statItem.dataset.filter;
      const currentFilters = appState.compras.filters;
      appState.compras.filters = currentFilters.includes(filter) ? [] : [filter];
      renderComprasSection();
    }
  });

  // Long press for editing title
  list.addEventListener('mousedown', (e) => handlePressStart(e, 'compras', pressTimer));
  list.addEventListener('touchstart', (e) => handlePressStart(e, 'compras', pressTimer), { passive: true });
  list.addEventListener('mousemove', (e) => handlePressMove(e, pressTimer));
  list.addEventListener('touchmove', (e) => handlePressMove(e, pressTimer), { passive: true });
  list.addEventListener('mouseup', () => handlePressEnd(pressTimer));
  list.addEventListener('mouseleave', () => handlePressEnd(pressTimer));
  list.addEventListener('touchend', () => handlePressEnd(pressTimer));

  // Category change logic
  list.addEventListener('mousedown', (e) => handleCategoryPressStart(e));
  list.addEventListener('touchstart', (e) => handleCategoryPressStart(e), { passive: true });
  list.addEventListener('mousemove', (e) => handleCategoryPressMove(e));
  list.addEventListener('touchmove', (e) => handleCategoryPressMove(e), { passive: true });
  list.addEventListener('mouseup', () => { clearTimeout(categoryPressTimer); categoryPressTimer = null; });
  list.addEventListener('mouseleave', () => { clearTimeout(categoryPressTimer); categoryPressTimer = null; });
  list.addEventListener('touchend', () => { clearTimeout(categoryPressTimer); categoryPressTimer = null; });

  // Selection mode (long-press)
  list.addEventListener('mousedown', (e) => handleSelectionStart(e, 'compras'));
  list.addEventListener('touchstart', (e) => handleSelectionStart(e, 'compras'), { passive: true });
  list.addEventListener('mousemove', (e) => handleSelectionMove(e));
  list.addEventListener('touchmove', (e) => handleSelectionMove(e), { passive: true });
  list.addEventListener('mouseup', handleSelectionEnd);
  list.addEventListener('mouseleave', handleSelectionEnd);
  list.addEventListener('touchend', handleSelectionEnd);

  // Restore selection state on items
  list.querySelectorAll('.item-card').forEach(card => {
    if (appState.compras.selectedItems.has(card.dataset.id)) {
      card.classList.add('selected');
    }
  });

  // Toggle selection mode class on list
  if (appState.compras.selectionMode || appState.compras.selectedItems.size > 0) {
    list.classList.add('selection-mode-active');
  } else {
    list.classList.remove('selection-mode-active');
  }

  // Render selection bar if active
  if (isSelectionActive('compras')) {
    renderSelectionBar('compras');
  }
}

function handleCategoryPressStart(e) {
  // Prevent category change if selection mode is active
  if (appState.compras.selectionMode || appState.compras.selectedItems.size > 0) return;

  const badge = e.target.closest('.badge-categoria');
  if (!badge) return;

  const touch = e.touches ? e.touches[0] : e;
  categoryStartX = touch.clientX;
  categoryStartY = touch.clientY;

  categoryPressTimer = setTimeout(() => {
    const id = badge.dataset.id;
    const currentCategory = badge.dataset.category;
    changeCategory(id, currentCategory);
  }, 600);
}

function handleCategoryPressMove(e) {
  if (!categoryPressTimer) return;
  const touch = e.touches ? e.touches[0] : e;
  const deltaX = Math.abs(touch.clientX - categoryStartX);
  const deltaY = Math.abs(touch.clientY - categoryStartY);
  
  if (deltaX > 8 || deltaY > 8) {
    clearTimeout(categoryPressTimer);
    categoryPressTimer = null;
  }
}


async function changeCategory(id, currentCategory) {
  const categories = [
    { value: 'supermercado', label: 'Supermercado' },
    { value: 'internet', label: 'Internet' },
    { value: 'farmacia', label: 'Farmacia' },
    { value: 'otros', label: 'Otros' }
  ];

  const availableCategories = categories.filter(cat => cat.value !== currentCategory);
  const buttons = availableCategories.map(cat => ({ label: cat.label, action: cat.value, primary: false }));

  showModal('Cambiar categoría', '', buttons, async (action) => {
    if (action && action !== 'cancel') {
      if (await updateItemField(id, 'compras', 'categoria', action)) {
        showToast('Categoría actualizada', 'success');
      }
    }
  });
}

// Crea una nueva lista personalizada desde el chip [+]
function createListModal() {
  const inputHtml = '<input type="text" id="new-list-input" placeholder="Nombre de la lista (ej. Empacar viaje)" maxlength="60" style="width:100%;padding:10px 12px;border-radius:8px;border:1px solid var(--border-subtle);background:var(--bg-secondary);color:var(--text-primary);font-size:16px;">';
  showModal('Nueva lista', inputHtml, [
    { label: 'Cancelar', action: 'cancel', primary: false },
    { label: 'Crear', action: 'create', primary: true }
  ], async (action) => {
    if (action !== 'create') return;
    const inputEl = document.getElementById('new-list-input');
    const nombre = (inputEl?.value || '').trim();
    if (!nombre) return;
    const newId = await addLista(nombre);
    if (newId) {
      // Inserción optimista: añade la lista al state local para que el chip
      // aparezca inmediatamente sin esperar al snapshot (que pudo fallar tras
      // un error de permisos previo y no reconectarse solo).
      appState.listas.items.unshift({
        id: newId,
        nombre: nombre.charAt(0).toUpperCase() + nombre.slice(1),
        userId: appState.userId,
        creadoEn: Date.now()
      });
      appState.listas.activeListId = newId;
      showToast('Lista creada', 'success');
      renderComprasSection();
    }
  });
}

// Gestiona una lista existente (renombrar / eliminar) tras pulsación larga en su chip
function manageListModal(id, currentName) {
  if (id === 'null') {
    showToast('"Sin lista" no se puede gestionar', 'revert');
    return;
  }
  showModal(currentName, '<p>¿Qué quieres hacer con esta lista?</p>', [
    { label: 'Renombrar', action: 'rename', primary: false },
    { label: 'Eliminar', action: 'delete', primary: true },
    { label: 'Cancelar', action: 'cancel', primary: false }
  ], async (action) => {
    if (action === 'rename') {
      const renameHtml = `<input type="text" id="rename-list-input" value="${currentName.replace(/"/g, '&quot;')}" maxlength="60" style="width:100%;padding:10px 12px;border-radius:8px;border:1px solid var(--border-subtle);background:var(--bg-secondary);color:var(--text-primary);font-size:16px;">`;
      showModal('Renombrar lista', renameHtml, [
        { label: 'Cancelar', action: 'cancel', primary: false },
        { label: 'Guardar', action: 'save', primary: true }
      ], async (sub) => {
        if (sub !== 'save') return;
        const nuevo = (document.getElementById('rename-list-input')?.value || '').trim();
        if (!nuevo || nuevo === currentName) return;
        if (await renameLista(id, nuevo)) {
          const l = appState.listas.items.find(i => i.id === id);
          if (l) l.nombre = nuevo.charAt(0).toUpperCase() + nuevo.slice(1);
          showToast('Lista renombrada', 'success');
          renderComprasSection();
        }
      });
    } else if (action === 'delete') {
      const count = appState.compras.items.filter(i => i.listId === id).length;
      const msg = count > 0
        ? `<p>Tiene ${count} producto(s). Se desvincularán (pasarán a "Sin lista"); no se borrarán.</p><p>¿Eliminar la lista?</p>`
        : '<p>¿Eliminar esta lista?</p>';
      showModal('Eliminar lista', msg, [
        { label: 'Cancelar', action: 'cancel', primary: false },
        { label: 'Eliminar', action: 'confirm', primary: true }
      ], async (sub) => {
        if (sub !== 'confirm') return;
        if (await deleteLista(id)) {
          appState.listas.items = appState.listas.items.filter(l => l.id !== id);
          appState.compras.items.forEach(i => { if (i.listId === id) i.listId = null; });
          if (appState.listas.activeListId === id) appState.listas.activeListId = null;
          showToast('Lista eliminada', 'success');
          renderComprasSection();
        }
      });
    }
  });
}
