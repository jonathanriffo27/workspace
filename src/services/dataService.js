import { 
  addDoc,
  setDoc,
  updateDoc, 
  deleteDoc, 
  doc,
  writeBatch,
  query,
  where,
  getDocs
} from "firebase/firestore";
import { db, collections } from "../firebase.js";
import { appState, notify } from "../store.js";
import { showToast } from "../ui/components/toast.js";
import { capitalizeFirstLetter } from "../utils/formatting.js";

const MAX_TEXT_LENGTH = 1000;

function sanitizeAndValidate(text, maxLength = MAX_TEXT_LENGTH) {
  if (!text) return '';
  const trimmed = text.trim();
  return trimmed.substring(0, maxLength);
}

export async function updateTitle(id, type, newTitle) {
  try {
    const sanitizedTitle = sanitizeAndValidate(newTitle, 200);
    if (!sanitizedTitle) throw new Error('Title is required');

    const docRef = doc(db, type, id);
    const updateData = type === 'compras' ? { nombre: sanitizedTitle } : { titulo: sanitizedTitle };
    showToast('Título actualizado', 'success');
    updateDoc(docRef, updateData).catch((err) => {
      console.error('Error updating title:', err);
      showToast('Error al actualizar título', 'error');
    });
  } catch (err) {
    console.error('Error updating title:', err);
    showToast('Error al actualizar título', 'error');
  }
}

export async function updateNotes(id, type, notes) {
  try {
    const sanitizedNotes = sanitizeAndValidate(notes, MAX_TEXT_LENGTH);
    const docRef = doc(db, type, id);
    updateDoc(docRef, { notas: sanitizedNotes }).catch((err) => {
      console.error('Error updating notes:', err);
      showToast('Error al guardar notas', 'error');
    });
    return true;
  } catch (err) {
    console.error('Error updating notes:', err);
    showToast('Error al guardar notas', 'error');
    return false;
  }
}

export async function updateItemField(id, type, field, value) {
  try {
    const docRef = doc(db, type, id);
    updateDoc(docRef, { [field]: value }).catch((err) => {
      console.error(`Error updating ${field}:`, err);
      showToast('Error al actualizar', 'error');
    });
    return true;
  } catch (err) {
    console.error(`Error updating ${field}:`, err);
    showToast('Error al actualizar', 'error');
    return false;
  }
}

/**
 * Updates metadata for a task (e.g., priority, due date)
 * @param {string} id - Task ID
 * @param {Object} data - Metadata object
 */
export async function updateTaskMeta(id, data) {
  try {
    const docRef = doc(db, 'tareas', id);
    updateDoc(docRef, data).catch((err) => {
      console.error('Error updating task meta:', err);
      showToast('Error al actualizar', 'error');
    });
    return true;
  } catch (err) {
    console.error('Error updating task meta:', err);
    showToast('Error al actualizar', 'error');
    return false;
  }
}

export async function toggleCompleted(id, type, currentStatus) {
  const isCompleted = currentStatus === true || currentStatus === 'true';
  const nextVal = !isCompleted;

  // 1. Actualización Optimista en el DOM
  const card = document.querySelector(`.item-card[data-id="${id}"]`);
  const checkbox = card?.querySelector('.checkbox');
  if (card && checkbox) {
    if (type === 'ideas') {
      card.classList.toggle('completed', nextVal);
      checkbox.classList.toggle('checked', nextVal);
    } else if (type === 'tareas') {
      if (isCompleted) {
        // Al desmarcar tarea completada (volver a pendiente)
        card.classList.remove('completed');
        checkbox.classList.remove('checked');
      } else {
        // Al marcar tarea como completada
        card.classList.add('completed');
        checkbox.classList.add('checked');
      }
    } else if (type === 'compras') {
      card.classList.toggle('completed', nextVal);
      checkbox.classList.toggle('checked', nextVal);
    }
  }

  // 2. Actualización Optimista en el Store
  const itemIndex = appState[type].items.findIndex(i => i.id === id);
  let oldItem = null;
  if (itemIndex !== -1) {
    oldItem = { ...appState[type].items[itemIndex] };
    const field = type === 'ideas' ? 'archivada' : 'completado';
    appState[type].items[itemIndex][field] = nextVal;

    if (type === 'tareas' && isCompleted) {
      appState[type].items[itemIndex].archivada = false;
    }
    // Omitimos re-render completo para no perder focos o animaciones bruscas
    // pero notificamos cambios de contadores de la stats-bar
    appState[type].hasRendered = true; // Evitar animaciones de entrada repetidas
  }

  // Actualizar stats-bar locales inmediatamente sin re-renderizar la lista
  updateStatsBar(type);

  const isCustomListItem = type === 'ideas' && oldItem?.tipo === 'lista';
  let message = '';
  if (type === 'ideas' && !isCustomListItem) {
    message = !isCompleted ? 'Idea archivada' : 'Idea restaurada';
  } else {
    message = !isCompleted ? 'Marcado como completado' : 'Marcado como pendiente';
  }
  showToast(message, !isCompleted ? 'success' : 'revert');

  try {
    const docRef = doc(db, type, id);
    
    if (type === 'tareas' && isCompleted) {
      const pendingItems = appState.tareas.items.filter(i => !i.completado && !i.archivada);
      const minPos = pendingItems.reduce((min, i) => {
        const pos = Number(i.posicion);
        return (!isNaN(pos)) ? Math.min(min, pos) : min;
      }, 0);
      
      const updateData = { 
        completado: false, 
        archivada: false,
        posicion: minPos - 1
      };
      
      if (itemIndex !== -1) {
        appState[type].items[itemIndex].posicion = updateData.posicion;
      }
      
      await updateDoc(docRef, updateData);
    } else {
      const field = type === 'ideas' ? 'archivada' : 'completado';
      const updateData = { [field]: nextVal };
      
      if (type === 'compras' && nextVal === false) {
        const pendingItems = appState.compras.items.filter(i => !i.completado);
        const minPos = pendingItems.reduce((min, i) => {
          const pos = Number(i.posicion);
          return (!isNaN(pos)) ? Math.min(min, pos) : min;
        }, 0);
        updateData.posicion = minPos - 1;
        
        if (itemIndex !== -1) {
          appState[type].items[itemIndex].posicion = updateData.posicion;
        }
      }
      
      await updateDoc(docRef, updateData);
    }
  } catch (err) {
    console.error('Error updating status:', err);
    showToast('Error al actualizar', 'error');

    // Revertir DOM si falla
    if (card && checkbox) {
      if (type === 'ideas' || type === 'compras') {
        card.classList.toggle('completed', isCompleted);
        checkbox.classList.toggle('checked', isCompleted);
      } else if (type === 'tareas') {
        card.classList.toggle('completed', isCompleted);
        checkbox.classList.toggle('checked', isCompleted);
      }
    }

    // Revertir Store si falla
    if (itemIndex !== -1 && oldItem) {
      appState[type].items[itemIndex] = oldItem;
      updateStatsBar(type);
    }
  }
}

// Función auxiliar para actualizar los contadores superiores de la stats-bar sin destruir la lista
function updateStatsBar(type) {
  const section = document.getElementById(`${type}-section`);
  if (!section) return;
  const statsBar = section.querySelector('.stats-bar');
  if (!statsBar) return;

  const items = appState[type].items;

  if (type === 'compras') {
    const counts = {
      supermercado: items.filter(i => i.categoria === 'supermercado').length,
      internet: items.filter(i => i.categoria === 'internet').length,
      farmacia: items.filter(i => i.categoria === 'farmacia').length
    };
    const CATEGORIES = ['supermercado', 'internet', 'farmacia'];
    CATEGORIES.forEach(cat => {
      const itemEl = statsBar.querySelector(`[data-filter="${cat}"] .stat-value`);
      if (itemEl) itemEl.textContent = counts[cat];
    });
  } else if (type === 'tareas') {
    const totalTareas = items.filter(i => !i.archivada).length;
    const archivedTareas = items.filter(i => i.archivada).length;
    const pendingTareas = items.filter(i => !i.completado && !i.archivada).length;

    const totalEl = statsBar.querySelector('[data-filter="todas"] .stat-value');
    const doneEl = statsBar.querySelector('[data-filter="archivadas"] .stat-value');
    const pendingEl = statsBar.querySelector('[data-filter="pendientes"] .stat-value');

    if (totalEl) totalEl.textContent = totalTareas;
    if (doneEl) doneEl.textContent = archivedTareas;
    if (pendingEl) pendingEl.textContent = pendingTareas;
  } else if (type === 'ideas') {
    const regularIdeas = items.filter(i => i.tipo !== 'lista');
    const listItems = items.filter(i => i.tipo === 'lista');

    const totalEl = statsBar.querySelector('[data-filter="todas"] .stat-value');
    const listEl = statsBar.querySelector('[data-filter="lista"] .stat-value');
    const pendingEl = statsBar.querySelector('[data-filter="pendientes"] .stat-value');

    if (totalEl) totalEl.textContent = regularIdeas.length;
    if (listEl) listEl.textContent = listItems.length;
    if (pendingEl) pendingEl.textContent = regularIdeas.filter(i => !i.archivada).length;
  }
}

export async function deleteItem(id, type) {
  showToast('Eliminado correctamente', 'success');
  deleteDoc(doc(db, type, id)).catch((err) => {
    console.error('Error deleting item:', err);
    showToast('Error al eliminar', 'error');
  });
}

export function normalizeDuplicateKey(text) {
  return String(text || '')
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function isDuplicateItem(type, title, { tipo = null } = {}) {
  const key = normalizeDuplicateKey(title);
  if (!key) return false;

  const items = appState[type]?.items || [];
  return items.some((item) => {
    if (type === 'ideas') {
      const itemIsList = item.tipo === 'lista';
      const targetIsList = tipo === 'lista';
      if (itemIsList !== targetIsList) return false;
      if (!targetIsList && item.archivada) return false;
    } else if (type === 'tareas') {
      if (item.archivada) return false;
    }
    const existingText = type === 'compras' ? item.nombre : item.titulo;
    return normalizeDuplicateKey(existingText) === key;
  });
}

export async function addItem(type, data) {
  let docRef = null;
  try {
    const processedData = { ...data };
    
    if (processedData.nombre) {
      processedData.nombre = capitalizeFirstLetter(sanitizeAndValidate(processedData.nombre, 200));
      if (!processedData.nombre) return false;
    }
    if (processedData.titulo) {
      processedData.titulo = capitalizeFirstLetter(sanitizeAndValidate(processedData.titulo, 200));
      if (!processedData.titulo) return false;
    }
    if (processedData.notas) {
      processedData.notas = sanitizeAndValidate(processedData.notas, MAX_TEXT_LENGTH);
    }

    const itemText = type === 'compras' ? processedData.nombre : processedData.titulo;
    if (isDuplicateItem(type, itemText, { tipo: processedData.tipo || null })) {
      showToast('Ya está en la lista', 'info');
      return 'duplicate';
    }

    // Initialize position to be at the top
    const currentItems = appState[type].items;
    const minPos = currentItems.reduce((min, i) => {
      const pos = Number(i.posicion);
      return (!isNaN(pos)) ? Math.min(min, pos) : min;
    }, 0);
    processedData.posicion = minPos - 1;

    const creadoEn = new Date();
    docRef = doc(collections[type]);
    const payload = {
      ...processedData,
      creadoEn,
      userId: appState.userId
    };

    // Inserción optimista inmediata (funciona también sin conexión)
    if (!appState[type].items.some(i => i.id === docRef.id)) {
      appState[type].items.unshift({
        id: docRef.id,
        ...processedData,
        creadoEn: creadoEn.getTime(),
        userId: appState.userId
      });
      notify();
    }

    // Persistir en segundo plano (Firestore localCache encola inmediatamente)
    setDoc(docRef, payload).catch((err) => {
      console.error('Error persisting added item:', err);
      appState[type].items = appState[type].items.filter(i => i.id !== docRef.id);
      notify();
      showToast('Error al guardar en la nube', 'error');
    });

    return true;
  } catch (err) {
    console.error('Error adding item:', err);
    if (docRef) {
      appState[type].items = appState[type].items.filter(i => i.id !== docRef.id);
      notify();
    }
    showToast('Error al añadir', 'error');
    return false;
  }
}

export async function deleteItemsBatch(ids, type) {
  if (!ids || ids.length === 0) return false;
  try {
    const batch = writeBatch(db);
    ids.forEach((id) => {
      batch.delete(doc(db, type, id));
    });
    batch.commit().catch((err) => {
      console.error('Error deleting items batch:', err);
      showToast('Error al eliminar elementos', 'error');
    });
    return true;
  } catch (err) {
    console.error('Error deleting items batch:', err);
    showToast('Error al eliminar elementos', 'error');
    return false;
  }
}

export async function moveItemsBatch(ids, fromType, toType) {
  if (!ids || ids.length === 0) return false;
  try {
    const currentItems = appState[toType].items;
    let minPos = currentItems.reduce((min, i) => {
      const pos = Number(i.posicion);
      return (!isNaN(pos)) ? Math.min(min, pos) : min;
    }, 0);

    const batch = writeBatch(db);
    let count = 0;

    ids.forEach((id) => {
      const item = appState[fromType].items.find(i => i.id === id);
      if (!item) return;

      const newItem = {
        creadoEn: new Date(),
        userId: appState.userId
      };

      const title = item.titulo || item.nombre || '';
      if (toType === 'compras') newItem.nombre = title;
      else newItem.titulo = title;

      const isDone = item.completado !== undefined ? item.completado : !!item.archivada;
      if (toType === 'ideas') newItem.archivada = isDone;
      else newItem.completado = isDone;

      if (toType !== 'compras') {
        newItem.notas = (toType === 'ideas' && appState.ideas.filter === 'lista') ? '' : (item.notas || '');
      }

      newItem.prioridad = toType === 'tareas' ? null : false;
      if (toType === 'ideas' && appState.ideas.filter === 'lista') {
        newItem.tipo = 'lista';
      }
      if (toType === 'compras') newItem.categoria = 'supermercado';
      if (toType === 'tareas') {
        newItem.fechaLimite = null;
        newItem.archivada = false;
      }

      minPos -= 1;
      newItem.posicion = minPos;

      const targetRef = doc(collections[toType]);
      batch.set(targetRef, newItem);
      batch.delete(doc(db, fromType, id));
      count++;
    });

    if (count === 0) return false;
    batch.commit().catch((err) => {
      console.error('Error moving items batch:', err);
      showToast('Error al mover elementos', 'error');
    });
    return true;
  } catch (err) {
    console.error('Error moving items batch:', err);
    showToast('Error al mover elementos', 'error');
    return false;
  }
}

export async function moveItem(id, fromType, toType) {
  try {
    const item = appState[fromType].items.find(i => i.id === id);
    if (!item) return false;

    const newItem = {
      creadoEn: item.creadoEn || new Date(),
      userId: appState.userId
    };

    // Title mapping
    const title = item.titulo || item.nombre || '';
    if (toType === 'compras') newItem.nombre = title;
    else newItem.titulo = title;

    // Status mapping
    const isDone = item.completado !== undefined ? item.completado : !!item.archivada;
    if (toType === 'ideas') newItem.archivada = isDone;
    else newItem.completado = isDone;

    // Notes mapping (if target supports it)
    if (toType !== 'compras') {
      newItem.notas = item.notas || '';
    }

    // Default values for specifics
    newItem.prioridad = toType === 'tareas' ? null : false;
    if (toType === 'compras') newItem.categoria = 'supermercado';
    if (toType === 'tareas') {
      newItem.fechaLimite = null;
    }

    // Set position to the top of the new list
    const currentItems = appState[toType].items;
    const minPos = currentItems.reduce((min, i) => {
      const pos = Number(i.posicion);
      return (!isNaN(pos)) ? Math.min(min, pos) : min;
    }, 0);
    newItem.posicion = minPos - 1;
    newItem.creadoEn = new Date();

    await addDoc(collections[toType], newItem);
    await deleteDoc(doc(db, fromType, id));
    return true;
  } catch (err) {
    console.error('Error moving item:', err);
    showToast('Error al mover elemento', 'error');
    return false;
  }
}

export async function reorderItem(id, type, direction, sortedItems) {
  try {
    const currentIndex = sortedItems.findIndex(i => i.id === id);
    if (currentIndex === -1) return false;

    const neighborIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (neighborIndex < 0 || neighborIndex >= sortedItems.length) return false;

    const currentItem = sortedItems[currentIndex];
    const neighborItem = sortedItems[neighborIndex];

    const currentDone = currentItem.completado !== undefined ? currentItem.completado : !!currentItem.archivada;
    const neighborDone = neighborItem.completado !== undefined ? neighborItem.completado : !!neighborItem.archivada;
    if (currentDone !== neighborDone) return false;

    const currentPos = (typeof currentItem.posicion === 'number' && !isNaN(currentItem.posicion)) ? currentItem.posicion : currentIndex;
    const neighborPos = (typeof neighborItem.posicion === 'number' && !isNaN(neighborItem.posicion)) ? neighborItem.posicion : neighborIndex;

    const docRef = doc(db, type, currentItem.id);
    const neighborRef = doc(db, type, neighborItem.id);

    let newCurrentPos = neighborPos;
    let newNeighborPos = currentPos;
    
    if (newCurrentPos === newNeighborPos) {
      newCurrentPos = direction === 'up' ? neighborPos - 1 : neighborPos + 1;
    }

    await updateDoc(docRef, { posicion: newCurrentPos });
    await updateDoc(neighborRef, { posicion: newNeighborPos });

    return true;
  } catch (err) {
    console.error('Error reordering item:', err);
    showToast('Error al reordenar', 'error');
    return false;
  }
}

export async function archiveCompletedTasks(userId) {
  if (!userId) return 0;
  try {
    // Consultamos tareas completadas del usuario y filtramos !archivada en cliente
    // (evita que where("archivada", "!=", true) excluya tareas nuevas sin el campo)
    const q = query(
      collections.tareas,
      where("userId", "==", userId),
      where("completado", "==", true)
    );

    const querySnapshot = await getDocs(q);
    const docsToArchive = querySnapshot.docs.filter(taskDoc => taskDoc.data().archivada !== true);
    if (docsToArchive.length === 0) return 0;

    const batch = writeBatch(db);
    docsToArchive.forEach(taskDoc => {
      const docRef = doc(db, 'tareas', taskDoc.id);
      batch.update(docRef, { archivada: true });
    });

    await batch.commit();
    console.log(`[TaskArchiver] ${docsToArchive.length} tareas archivadas`);
    return docsToArchive.length;
  } catch (err) {
    console.error('[TaskArchiver] Error al archivar:', err);
    return 0;
  }
}
