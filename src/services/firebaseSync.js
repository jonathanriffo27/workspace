import { 
  onSnapshot, 
  addDoc, 
  query,
  orderBy,
  where,
  getDocs,
  serverTimestamp,
  limit
} from "firebase/firestore";
import { collections } from "../firebase.js";
import { appState, STORAGE_KEYS, notify } from "../store.js";
import { loadFromStorage, saveToStorage } from "../utils/storage.js";

async function migrateDataIfNecessary(userId) {
  const migrationKey = `workspace_legacy_migrated_${userId}`;
  if (localStorage.getItem(migrationKey) === 'true') return;

  const collectionsToCheck = [
    { key: STORAGE_KEYS.compras, collection: collections.compras, type: 'compras' },
    { key: STORAGE_KEYS.ideas, collection: collections.ideas, type: 'ideas' },
    { key: STORAGE_KEYS.tareas, collection: collections.tareas, type: 'tareas' }
  ];

  const promises = collectionsToCheck.map(async (col) => {
    const localData = loadFromStorage(col.key);
    if (localData.length > 0) {
      try {
        const q = query(col.collection, where("userId", "==", userId), limit(1));
        const snapshot = await getDocs(q);
        
        if (snapshot.empty) {
          console.log(`Migrating ${col.type} to Firestore...`);
          for (const item of localData) {
            const { id, ...data } = item;
            await addDoc(col.collection, {
              ...data,
              userId: userId,
              creadoEn: item.creadoEn ? new Date(item.creadoEn) : serverTimestamp()
            });
          }
          localStorage.removeItem(col.key);
          console.log(`${col.type} migration complete.`);
        } else {
          localStorage.removeItem(col.key);
        }
      } catch (err) {
        console.error(`Error migrating ${col.type}:`, err);
      }
    }
  });

  await Promise.all(promises);

  try {
    localStorage.setItem(migrationKey, 'true');
  } catch (error) {
    // La marca solo evita checks repetidos; no es crítica para sincronizar.
  }
}

function safeToMillis(val) {
  if (!val) return Date.now();
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return isNaN(parsed) ? Date.now() : parsed;
  }
  if (typeof val.seconds === 'number') return val.seconds * 1000;
  return Date.now();
}

let unsubCompras = null;
let unsubIdeas = null;
let unsubTareas = null;
let unsubListas = null;

const RETRY_DELAYS = [2000, 5000, 10000, 20000, 30000];

function scheduleSequentialRetry(moduleName, retryFn, attempt = 0) {
  if (attempt >= RETRY_DELAYS.length) return;
  setTimeout(() => {
    if (appState.userId) {
      retryFn(attempt + 1);
    }
  }, RETRY_DELAYS[attempt]);
}

export function initComprasSync(attempt = 0) {
  const userId = appState.userId;
  if (!userId || unsubCompras) return;

  const qCompras = query(collections.compras, where("userId", "==", userId), orderBy("creadoEn", "desc"), limit(appState.compras.limit));
  unsubCompras = onSnapshot(qCompras, (snapshot) => {
    appState.compras.items = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      creadoEn: safeToMillis(doc.data().creadoEn)
    }));
    appState.compras.hasMore = snapshot.docs.length === appState.compras.limit;
    appState.compras.loading = false;
    appState.compras.hasRendered = false;
    saveToStorage(`${STORAGE_KEYS.compras}_${userId}`, appState.compras.items);
    notify();
  }, (err) => {
    console.error('[compras] snapshot error:', err);
    unsubCompras = null;
    scheduleSequentialRetry('compras', initComprasSync, attempt);
  });
  appState.unsubscribes.push(unsubCompras);
}

export function initIdeasSync(attempt = 0) {
  const userId = appState.userId;
  if (!userId || unsubIdeas) return;

  const qIdeas = query(collections.ideas, where("userId", "==", userId), orderBy("creadoEn", "desc"), limit(appState.ideas.limit));
  unsubIdeas = onSnapshot(qIdeas, (snapshot) => {
    appState.ideas.items = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      creadoEn: safeToMillis(doc.data().creadoEn)
    }));
    appState.ideas.hasMore = snapshot.docs.length === appState.ideas.limit;
    appState.ideas.loading = false;
    appState.ideas.hasRendered = false;
    saveToStorage(`${STORAGE_KEYS.ideas}_${userId}`, appState.ideas.items);
    notify();
  }, (err) => {
    console.error('[ideas] snapshot error:', err);
    unsubIdeas = null;
    scheduleSequentialRetry('ideas', initIdeasSync, attempt);
  });
  appState.unsubscribes.push(unsubIdeas);
}

export function initTareasSync(attempt = 0) {
  const userId = appState.userId;
  if (!userId || unsubTareas) return;

  const qTareas = query(collections.tareas, where("userId", "==", userId), orderBy("creadoEn", "desc"), limit(appState.tareas.limit));
  unsubTareas = onSnapshot(qTareas, (snapshot) => {
    appState.tareas.items = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      creadoEn: safeToMillis(doc.data().creadoEn),
      fechaLimite: doc.data().fechaLimite
    }));
    appState.tareas.hasMore = snapshot.docs.length === appState.tareas.limit;
    appState.tareas.loading = false;
    appState.tareas.hasRendered = false;
    saveToStorage(`${STORAGE_KEYS.tareas}_${userId}`, appState.tareas.items);
    notify();
  }, (err) => {
    console.error('[tareas] snapshot error:', err);
    unsubTareas = null;
    scheduleSequentialRetry('tareas', initTareasSync, attempt);
  });
  appState.unsubscribes.push(unsubTareas);
}

export function initListasSync(attempt = 0) {
  const userId = appState.userId;
  if (!userId || unsubListas) return;

  const qListas = query(collections.listas, where("userId", "==", userId), orderBy("creadoEn", "desc"), limit(appState.listas.limit));
  unsubListas = onSnapshot(qListas, (snapshot) => {
    appState.listas.items = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      creadoEn: safeToMillis(doc.data().creadoEn)
    }));
    appState.listas.hasMore = snapshot.docs.length === appState.listas.limit;
    appState.listas.loading = false;
    appState.listas.hasRendered = false;
    saveToStorage(`${STORAGE_KEYS.listas}_${userId}`, appState.listas.items);
    notify();
  }, (err) => {
    console.error('[listas] snapshot error:', err);
    unsubListas = null;
    scheduleSequentialRetry('listas', initListasSync, attempt);
  });
  appState.unsubscribes.push(unsubListas);
}

export function loadMoreItems(type) {
  if (appState[type].hasMore) {
    appState[type].limit += 50;
    appState[type].loading = true;
    notify();
    
    // Forzamos reinicio de la suscripción con el nuevo límite
    if (type === 'compras' && unsubCompras) { unsubCompras(); unsubCompras = null; initComprasSync(); }
    else if (type === 'ideas' && unsubIdeas) { unsubIdeas(); unsubIdeas = null; initIdeasSync(); }
    else if (type === 'tareas' && unsubTareas) { unsubTareas(); unsubTareas = null; initTareasSync(); }
    else if (type === 'listas' && unsubListas) { unsubListas(); unsubListas = null; initListasSync(); }
  }
}

export async function initFirestoreSync() {
  const userId = appState.userId;
  if (!userId) return;

  // Limpiar estados anteriores para evitar duplicados si se llama re-inicialización
  appState.unsubscribes.forEach(fn => {
    try { fn(); } catch (e) {}
  });
  appState.unsubscribes = [];
  unsubCompras = null;
  unsubIdeas = null;
  unsubTareas = null;
  unsubListas = null;

  appState.firestoreInitialized = true;

  // Priorizamos Ideas para que la captura rápida de voz tenga datos visibles antes.
  initIdeasSync();
  requestAnimationFrame(() => {
    initComprasSync();
    initTareasSync();
    initListasSync();
  });

  migrateDataIfNecessary(userId).catch((error) => {
    console.error('Error during background migration:', error);
  });
}

// Helper de emergencia: si el listener de listas quedó muerto por un error de
// permisos previo al deploy, se puede forzar su reinicialización desde la
// consola del navegador con `retryListas()`.
export function retryListas() {
  if (unsubListas) { unsubListas(); unsubListas = null; }
  initListasSync();
}
window.retryListas = retryListas;
