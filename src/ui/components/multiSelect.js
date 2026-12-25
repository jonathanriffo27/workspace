import { appState, notify } from '../../store.js';
import { deleteItemsBatch, moveItemsBatch } from '../../services/dataService.js';
import { showToast } from '../components/toast.js';
import { showModal } from '../components/modal.js';
import { copyTextToClipboard } from '../../utils/share.js';

let selectionTimer = null;
let currentSection = null;
let startX = 0;
let startY = 0;
let suppressNextSelectionClick = false;

export function consumeSelectionClickSuppression() {
  if (suppressNextSelectionClick) {
    suppressNextSelectionClick = false;
    return true;
  }
  return false;
}

export function handleSelectionStart(e, section) {
  const card = e.target.closest('.item-card');
  if (!card) return;
  
  const isInput = e.target.closest('input, textarea, select, .is-editing');
  if (isInput) return;

  // If clicking on title, category badge, or drag handle and NOT in selection mode, let specific elements handle it
  const isInteractive = e.target.closest('.item-text, .badge-categoria, .drag-handle');
  if (isInteractive && !appState[section].selectionMode && appState[section].selectedItems.size === 0) return;

  currentSection = section;
  const touch = e.touches ? e.touches[0] : e;
  startX = touch.clientX;
  startY = touch.clientY;
  suppressNextSelectionClick = false;

  clearTimeout(selectionTimer);
  selectionTimer = setTimeout(() => {
    selectionTimer = null;
    suppressNextSelectionClick = true;
    const id = card.dataset.id;
    enterSelectionMode(section);
    toggleSelection(section, id);
    setTimeout(() => {
      suppressNextSelectionClick = false;
    }, 400);
  }, 600);
}

export function handleSelectionMove(e) {
  if (!selectionTimer) return;
  const touch = e.touches ? e.touches[0] : e;
  const deltaX = Math.abs(touch.clientX - startX);
  const deltaY = Math.abs(touch.clientY - startY);
  
  if (deltaX > 8 || deltaY > 8) {
    clearTimeout(selectionTimer);
    selectionTimer = null;
  }
}

export function enterSelectionMode(section) {
  appState[section].selectionMode = true;
}

export function exitSelectionMode(section) {
  appState[section].selectionMode = false;
}

export function handleSelectionEnd() {
  clearTimeout(selectionTimer);
  selectionTimer = null;
}


export function toggleSelection(section, id) {
  const selected = appState[section].selectedItems;
  const list = document.querySelector(`#${section}-section .items-list`);
  
  if (selected.has(id)) {
    selected.delete(id);
    document.querySelector(`.item-card[data-id="${id}"]`)?.classList.remove('selected');
  } else {
    selected.add(id);
    document.querySelector(`.item-card[data-id="${id}"]`)?.classList.add('selected');
  }

  // Actualizar clase de modo selección y estado manualmente para evitar re-render completo
  if (list) {
    if (selected.size > 0) {
      list.classList.add('selection-mode-active');
      appState[section].selectionMode = true;
    } else {
      list.classList.remove('selection-mode-active');
      appState[section].selectionMode = false;
    }
  }
  
  renderSelectionBar(section);
}

export function clearSelection(section) {
  const selected = appState[section].selectedItems;
  const list = document.querySelector(`#${section}-section .items-list`);

  selected.forEach(id => {
    document.querySelector(`.item-card[data-id="${id}"]`)?.classList.remove('selected');
  });
  selected.clear();
  appState[section].selectionMode = false;

  if (list) {
    list.classList.remove('selection-mode-active');
  }

  hideSelectionBar(section);
}

export function renderSelectionBar(section) {
  const sectionEl = document.getElementById(`${section}-section`);
  if (!sectionEl) return;
  
  let bar = sectionEl.querySelector('.selection-bar');
  const count = appState[section].selectedItems.size;
  
  if (count === 0) {
    if (bar) bar.remove();
    return;
  }
  
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'selection-bar';
    bar.innerHTML = `
      <span class="selection-count"><span class="selection-count-num">${count}</span><span class="selection-count-word"> seleccionado${count > 1 ? 's' : ''}</span></span>
      <div class="selection-actions">
        <button class="selection-copy-btn" title="Copiar seleccionados" aria-label="Copiar seleccionados">
          <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span class="selection-btn-label">Copiar</span>
        </button>
        <button class="selection-move-btn" title="Mover seleccionados" aria-label="Mover seleccionados">
          <svg viewBox="0 0 24 24"><path d="M15 10l5 5-5 5M4 4v7a4 4 0 004 4h12" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span class="selection-btn-label">Mover</span>
        </button>
        <button class="selection-delete-btn" title="Eliminar seleccionados" aria-label="Eliminar seleccionados">
          <svg viewBox="0 0 24 24"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span class="selection-btn-label">Eliminar</span>
        </button>
        <button class="selection-cancel-btn" title="Cancelar selección" aria-label="Cancelar selección">
          <svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
    `;
    sectionEl.appendChild(bar);

    bar.querySelector('.selection-copy-btn').addEventListener('click', () => {
      copySelectedItems(section);
    });

    bar.querySelector('.selection-move-btn').addEventListener('click', () => {
      moveSelectedItems(section);
    });
    
    bar.querySelector('.selection-delete-btn').addEventListener('click', () => {
      deleteSelectedItems(section);
    });
    
    bar.querySelector('.selection-cancel-btn').addEventListener('click', () => {
      clearSelection(section);
    });
  }
  
  const numEl = bar.querySelector('.selection-count-num');
  const wordEl = bar.querySelector('.selection-count-word');
  if (numEl) numEl.textContent = String(count);
  if (wordEl) wordEl.textContent = ` seleccionado${count > 1 ? 's' : ''}`;
}

export async function copySelectedItems(section) {
  const sectionEl = document.getElementById(`${section}-section`);
  const selectedCards = sectionEl
    ? Array.from(sectionEl.querySelectorAll('.item-card.selected'))
    : [];

  let lines = selectedCards
    .map((card) => card.querySelector('.item-text')?.textContent?.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    const selectedIds = Array.from(appState[section].selectedItems);
    lines = selectedIds
      .map((id) => appState[section].items.find((i) => i.id === id))
      .filter(Boolean)
      .map((item) => (item.nombre || item.titulo || '').trim())
      .filter(Boolean);
  }

  if (lines.length === 0) return;

  const text = lines.length === 1 ? lines[0] : lines.map((l) => `• ${l}`).join('\n');
  const ok = await copyTextToClipboard(text);
  clearSelection(section);

  if (ok) {
    showToast(`${lines.length} elemento${lines.length > 1 ? 's' : ''} copiado${lines.length > 1 ? 's' : ''}`, 'success');
  } else {
    showToast('Error al copiar elementos', 'error');
  }
}

function hideSelectionBar(section) {
  const sectionEl = document.getElementById(`${section}-section`);
  sectionEl?.querySelector('.selection-bar')?.remove();
}

export async function deleteSelectedItems(section) {
  const selected = Array.from(appState[section].selectedItems);
  const count = selected.length;
  
  showModal(
    `Eliminar ${count} elemento${count > 1 ? 's' : ''}`, 
    `<p>¿Estás seguro de que quieres eliminar ${count} elemento${count > 1 ? 's' : ''}?</p>`,
    [
      { label: 'Cancelar', action: 'cancel', primary: false },
      { label: 'Eliminar', action: 'delete', primary: true }
    ],
    async (action) => {
      if (action === 'delete') {
        const ok = await deleteItemsBatch(selected, section);
        clearSelection(section);
        if (ok) {
          showToast(`${count} elemento${count > 1 ? 's' : ''} eliminad${count > 1 ? 'os' : 'o'}`, 'success');
        }
      }
    }
  );
}

export async function moveSelectedItems(section) {
  const selected = Array.from(appState[section].selectedItems);
  const count = selected.length;
  
  const modules = [
    { label: 'Compras', action: 'compras', primary: false },
    { label: 'Ideas', action: 'ideas', primary: false },
    { label: 'Tareas', action: 'tareas', primary: false }
  ].filter(m => m.action !== section);

  showModal(
    `Mover ${count} elemento${count > 1 ? 's' : ''}`,
    `<p>Selecciona el módulo de destino para ${count > 1 ? 'estos elementos' : 'este elemento'}:</p>`,
    [...modules, { label: 'Cancelar', action: 'cancel', primary: false }],
    async (targetModule) => {
      if (targetModule && targetModule !== 'cancel') {
        const ok = await moveItemsBatch(selected, section, targetModule);
        clearSelection(section);
        if (ok) {
          showToast(`${count} elemento${count > 1 ? 's' : ''} movid${count > 1 ? 'os' : 'o'} a ${targetModule}`, 'success');
        }
      }
    }
  );
}

export function isSelectionActive(section) {
  return appState[section].selectedItems.size > 0;
}

export function removeFromSelection(section, id) {
  if (appState[section].selectedItems.has(id)) {
    appState[section].selectedItems.delete(id);
    document.querySelector(`.item-card[data-id="${id}"]`)?.classList.remove('selected');
    
    const list = document.querySelector(`#${section}-section .items-list`);
    if (list && appState[section].selectedItems.size === 0) {
      list.classList.remove('selection-mode-active');
      appState[section].selectionMode = false;
    }
    
    renderSelectionBar(section);
  }
}

export function clearAllSelections() {
  ['compras', 'tareas', 'ideas'].forEach(section => {
    if (appState[section].selectedItems.size > 0) {
      clearSelection(section);
    }
  });
}

export function handleClickOutside(e, activeSection) {
  if (!activeSection) return;
  
  const isClickOnItem = e.target.closest('.item-card');
  const isClickOnSelectionBar = e.target.closest('.selection-bar');
  const isClickOnInput = e.target.closest('input, textarea, select');
  
  if (!isClickOnItem && !isClickOnSelectionBar && !isClickOnInput) {
    if (appState[activeSection].selectedItems.size > 0) {
      clearSelection(activeSection);
    }
  }
}