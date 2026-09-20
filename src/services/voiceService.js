import { 
  addDoc, 
  serverTimestamp 
} from "firebase/firestore";
import { collections } from "../firebase.js";
import { appState } from "../store.js";
import { showToast } from "../ui/components/toast.js";
import { switchTab } from "../ui/navigation.js";
import { 
  cleanVoiceText, 
  splitIntoItems,
  hasMultipleItems
} from "../utils/formatting.js";
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Capacitor } from '@capacitor/core';

// --- Estado del camino nativo (plugin de Capacitor) ---
let isRecording = false;
let isStarting = false;
let voiceTimer = null;
let voiceStopTimer = null;
let partialResultsListener = null;
let touchStartedOnIdeasNav = false;
let processingToast = null;
const LONG_PRESS_DURATION = 600;
const TIMEOUT_MS = 25000;
const MAX_RECORDING_MS = 20000;
const STOP_TIMEOUT_MS = 1500;

export function initVoiceCapture() {
  if (Capacitor.isNativePlatform()) {
    initNativeVoiceCapture();
  } else {
    initWebVoiceCapture();
  }
}

function handleFinalText(text) {
  const container = document.getElementById('toast-container');
  if (container) {
    processingToast = document.createElement('div');
    processingToast.className = 'toast info processing';
    processingToast.innerHTML = `
      <span class="toast-icon">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="var(--accent-primary)" stroke-width="2.5" stroke-linecap="round">
          <circle cx="12" cy="12" r="9" stroke-opacity="0.25"/>
          <path d="M12 3a9 9 0 0 1 9 9" stroke-dasharray="40 100"/>
        </svg>
      </span>
      <span class="toast-message">Procesando audio...</span>
    `;
    container.appendChild(processingToast);
  }
  processVoiceCapture(text);
}

// ---------------------------------------------------------------------------
// App nativa (Android/iOS): plugin de reconocimiento de voz de Capacitor
// ---------------------------------------------------------------------------
function initNativeVoiceCapture() {
  const overlay = document.getElementById('voice-overlay');
  const transcriptEl = document.getElementById('voice-transcript');
  const ideasNav = document.querySelector('.nav-item[data-tab="ideas"]');
  let lastTranscript = '';
  let stopping = false;
  const availabilityPromise = SpeechRecognition.available()
    .then((availability) => !!availability?.available)
    .catch(() => false);

  if (!ideasNav) return;

  const resetVoiceUi = () => {
    clearTimeout(voiceTimer);
    clearTimeout(voiceStopTimer);
    voiceTimer = null;
    voiceStopTimer = null;
    isRecording = false;
    isStarting = false;
    touchStartedOnIdeasNav = false;
    ideasNav.classList.remove('preparing');
    ideasNav.classList.remove('recording');
    overlay?.classList.remove('active');
    overlay?.classList.remove('analyzing');
    if (transcriptEl) {
      transcriptEl.textContent = 'Habla ahora...';
      delete transcriptEl.dataset.hasContent;
    }
    lastTranscript = '';
  };

  const stopSpeechRecognitionSafely = async () => {
    try {
      await Promise.race([
        SpeechRecognition.stop(),
        new Promise(resolve => setTimeout(resolve, STOP_TIMEOUT_MS))
      ]);
    } catch (error) {
      console.error('Error stopping speech recognition:', error);
    }
  };

  const removePartialResultsListener = async () => {
    if (!partialResultsListener) return;
    try {
      await partialResultsListener.remove();
    } catch (error) {
      console.error('Error removing speech listener:', error);
    }
    partialResultsListener = null;
  };

  const cancelRecording = async ({ stopNative = false } = {}) => {
    const shouldStopNative = stopNative || isRecording;
    resetVoiceUi();
    await removePartialResultsListener();
    if (shouldStopNative) {
      await stopSpeechRecognitionSafely();
    }
  };

  const startRecording = async () => {
    if (isRecording || isStarting) return;
    isStarting = true;
    try {
      const isAvailable = await availabilityPromise;
      if (!isAvailable) {
        isStarting = false;
        console.warn('Speech Recognition not available on this device');
        showToast('Reconocimiento de voz no disponible', 'error');
        return;
      }

      const permissions = await SpeechRecognition.checkPermissions();
      if (permissions.speechRecognition !== 'granted') {
        const newPermissions = await SpeechRecognition.requestPermissions();
        if (newPermissions.speechRecognition !== 'granted') {
          isStarting = false;
          showToast('Permiso de micrófono denegado', 'error');
          return;
        }
      }

      ideasNav.classList.add('preparing');
      await removePartialResultsListener();
      lastTranscript = '';

      partialResultsListener = await SpeechRecognition.addListener('partialResults', (data) => {
        const transcript = data.matches?.[0]?.trim();
        if (transcript) {
          lastTranscript = transcript;
          if (transcriptEl) {
            transcriptEl.textContent = transcript;
            transcriptEl.dataset.hasContent = 'true';
          }
        }
      });
      
      await SpeechRecognition.start({
        language: 'es-ES',
        maxResults: 1,
        prompt: 'Habla ahora...',
        partialResults: true,
        popup: false
      });
      
      isStarting = false;
      isRecording = true;
      if (!touchStartedOnIdeasNav) {
        await cancelRecording({ stopNative: true });
        return;
      }

      ideasNav.classList.remove('preparing');
      ideasNav.classList.add('recording');
      overlay?.classList.add('active');
      if (transcriptEl) {
        transcriptEl.textContent = 'Habla ahora...';
        delete transcriptEl.dataset.hasContent;
      }
       
      try {
        await Haptics.impact({ style: ImpactStyle.Medium });
      } catch (error) {
        // La vibración es opcional y puede fallar según dispositivo/permisos.
      }

      voiceStopTimer = setTimeout(() => {
        if (isRecording) stopRecording();
      }, MAX_RECORDING_MS);

    } catch (e) {
      console.error('Error starting voice capture:', e);
      await cancelRecording({ stopNative: true });
      showToast('Error al iniciar micrófono', 'error');
    }
  };

  const stopRecording = async () => {
    if (!isRecording || stopping) return;
    stopping = true;
    try {
      // Ocultar overlay e indicadores visuales de inmediato al levantar el dedo
      overlay?.classList.remove('active');
      ideasNav?.classList.remove('recording');
      ideasNav?.classList.remove('preparing');

      await stopSpeechRecognitionSafely();
      await new Promise(resolve => setTimeout(resolve, 250));

      const text = (lastTranscript || (
        transcriptEl?.dataset.hasContent === 'true' ? transcriptEl.textContent.trim() : ''
      )).trim();

      await removePartialResultsListener();
      resetVoiceUi();

      try {
        await Haptics.impact({ style: ImpactStyle.Light });
      } catch (error) {
        // La vibración es opcional y puede fallar según dispositivo/permisos.
      }

      if (text && text.length > 1) {
        handleFinalText(text);
      }
    } finally {
      stopping = false;
    }
  };

  ideasNav.addEventListener('touchstart', () => {
    touchStartedOnIdeasNav = true;
    voiceTimer = setTimeout(startRecording, LONG_PRESS_DURATION); 
  }, { passive: true });

  window.addEventListener('touchend', () => { 
    clearTimeout(voiceTimer); 
    if (isRecording && touchStartedOnIdeasNav) stopRecording();
    touchStartedOnIdeasNav = false;
  });

  window.addEventListener('touchcancel', () => {
    clearTimeout(voiceTimer);
    if (isRecording && touchStartedOnIdeasNav) stopRecording();
    touchStartedOnIdeasNav = false;
  });

  overlay?.addEventListener('click', () => {
    cancelRecording();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && isRecording) {
      cancelRecording();
    }
  });
}

// ---------------------------------------------------------------------------
// Web: Web Speech API del navegador
// Restaurado de la implementación que funcionaba antes del commit 303ed0a
// ---------------------------------------------------------------------------
function initWebVoiceCapture() {
  const WebSpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!WebSpeechRecognition) return;

  const overlay = document.getElementById('voice-overlay');
  const transcriptEl = document.getElementById('voice-transcript');
  const ideasNav = document.querySelector('.nav-item[data-tab="ideas"]');

  if (!ideasNav) return;

  // Una única instancia reutilizada entre capturas (como en la versión original).
  const recognition = new WebSpeechRecognition();
  recognition.lang = 'es-ES';
  recognition.continuous = true;
  recognition.interimResults = true;

  let webRecording = false;
  let webVoiceTimer = null;
  let webStopTimer = null;
  let webTouchStarted = false;

  const hideWebUi = () => {
    clearTimeout(webStopTimer);
    webStopTimer = null;
    webRecording = false;
    ideasNav.classList.remove('preparing');
    ideasNav.classList.remove('recording');
    overlay?.classList.remove('active');
  };

  const startRecording = () => {
    if (webRecording) return;
    try {
      try { recognition.stop(); } catch (e) {}
      
      // Feedback de carga sutil en el botón
      ideasNav.classList.add('preparing');
      
      recognition.start();
    } catch (e) {
      console.error('Error starting voice capture:', e);
      ideasNav.classList.remove('preparing');
      showToast('Error al iniciar micrófono', 'error');
    }
  };

  const stopRecording = () => {
    if (!webRecording) return;
    try { recognition.stop(); } catch (e) {}
    hideWebUi();
  };

  recognition.onstart = () => {
    // Si el usuario ya soltó el botón mientras iniciaba, cancelar de inmediato.
    if (!webTouchStarted) {
      try { recognition.stop(); } catch (e) {}
      hideWebUi();
      return;
    }

    webRecording = true;
    ideasNav.classList.remove('preparing');
    ideasNav.classList.add('recording');
    overlay?.classList.add('active');
    if (transcriptEl) {
      transcriptEl.textContent = 'Habla ahora...';
      delete transcriptEl.dataset.hasContent;
    }
    if ('vibrate' in navigator) navigator.vibrate(50);

    webStopTimer = setTimeout(() => {
      if (webRecording) stopRecording();
    }, MAX_RECORDING_MS);
  };

  recognition.onresult = (event) => {
    let interimTranscript = '';
    let finalTranscript = '';
    for (let i = event.resultIndex; i < event.results.length; ++i) {
      if (event.results[i].isFinal) finalTranscript += event.results[i][0].transcript;
      else interimTranscript += event.results[i][0].transcript;
    }
    const resultText = finalTranscript || interimTranscript;
    if (resultText && transcriptEl) {
      transcriptEl.textContent = resultText;
      transcriptEl.dataset.hasContent = 'true';
    }
  };

  recognition.onerror = (event) => {
    const code = event?.error;
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      showToast('Permiso de micrófono denegado', 'error');
    }
    hideWebUi();
  };

  recognition.onend = () => {
    const text = transcriptEl?.dataset.hasContent === 'true' ? transcriptEl.textContent.trim() : '';
    hideWebUi();
    if (transcriptEl) delete transcriptEl.dataset.hasContent;

    if (text && text.length > 1) {
      handleFinalText(text);
    }
  };

  ideasNav.addEventListener('mousedown', () => {
    webTouchStarted = true;
    webVoiceTimer = setTimeout(startRecording, LONG_PRESS_DURATION);
  });
  ideasNav.addEventListener('touchstart', () => {
    webTouchStarted = true;
    webVoiceTimer = setTimeout(startRecording, LONG_PRESS_DURATION);
  }, { passive: true });
  window.addEventListener('mouseup', () => {
    clearTimeout(webVoiceTimer);
    if (webRecording) stopRecording();
    webTouchStarted = false;
  });
  window.addEventListener('touchend', () => {
    clearTimeout(webVoiceTimer);
    if (webRecording) stopRecording();
    webTouchStarted = false;
  });
  window.addEventListener('touchcancel', () => {
    clearTimeout(webVoiceTimer);
    if (webRecording) stopRecording();
    webTouchStarted = false;
  });
}

async function processVoiceCapture(text) {
  if (!appState.userId) {
    if (processingToast) {
      processingToast.remove();
      processingToast = null;
    }
    showToast('Inicia sesión para guardar capturas', 'error');
    return;
  }

  const timeoutId = setTimeout(() => {
    if (processingToast) {
      processingToast.remove();
      processingToast = null;
    }
    showToast('Tiempo de procesamiento agotado. Intenta de nuevo.', 'error');
  }, TIMEOUT_MS);

  const statusEl = document.querySelector('.voice-status');
  const overlay = document.getElementById('voice-overlay');

  if (statusEl) statusEl.textContent = 'Analizando con IA...';
  if (overlay) overlay.classList.add('analyzing');

  try {
    const result = await categorizeWithLLM(text);

    const module = result.category || result.module || 'ideas';

    let itemsRaw = result.items || result.titles || result.products || result.elements;

    if (!Array.isArray(itemsRaw) || itemsRaw.length === 0) {
      itemsRaw = splitIntoItems(text, module);
    } else if (itemsRaw.length === 1 && typeof itemsRaw[0] === 'string' && hasMultipleItems(itemsRaw[0], module)) {
      itemsRaw = splitIntoItems(itemsRaw[0], module);
    }

    const getDefaultSubcat = (mod) => {
      if (mod === 'compras') return 'supermercado';
      if (mod === 'tareas') return null;
      return null;
    };

    const items = itemsRaw.map(item => {
      const title = typeof item === 'string' ? item : (item.title || item.name || item.product || '');
      let notes = typeof item === 'object' ? (item.notes || item.detail || item.description || '') : '';
      if (!title) return null;

      // Para ideas: usar el resumen de la IA como título y guardar texto original en notas
      if (module === 'ideas') {
        const finalTitle = typeof item === 'object' && item.title ? item.title : title;
        return { 
          module, 
          subcat: null, 
          title: cleanVoiceText(finalTitle),
          notes: text.trim() // Siempre guardamos el original completo
        };
      }

      return { 
        module, 
        subcat: result.subcat || getDefaultSubcat(module), 
        title: cleanVoiceText(title),
        notes: notes.trim() || ''
      };
    }).filter(Boolean);

    let mainModule = items[0]?.module || 'ideas';

    let currentMinPos = {
      compras: appState.compras?.items?.reduce((min, i) => {
        const pos = Number(i.posicion);
        return (!isNaN(pos)) ? Math.min(min, pos) : min;
      }, 0) || 0,
      tareas: appState.tareas?.items?.reduce((min, i) => {
        const pos = Number(i.posicion);
        return (!isNaN(pos)) ? Math.min(min, pos) : min;
      }, 0) || 0,
      ideas: appState.ideas?.items?.reduce((min, i) => {
        const pos = Number(i.posicion);
        return (!isNaN(pos)) ? Math.min(min, pos) : min;
      }, 0) || 0,
    };

    const writePromises = items.filter(i => i.title).map(({ module, subcat, title, notes }) => {
      if (module === 'compras') {
        currentMinPos.compras -= 1;
        return addDoc(collections.compras, { nombre: title, categoria: subcat || 'supermercado', prioridad: false, posicion: currentMinPos.compras, completado: false, creadoEn: serverTimestamp(), userId: appState.userId });
      } else if (module === 'tareas') {
        currentMinPos.tareas -= 1;
        return addDoc(collections.tareas, { titulo: title, prioridad: subcat || null, posicion: currentMinPos.tareas, fechaLimite: null, notas: notes || '', completado: false, creadoEn: serverTimestamp(), userId: appState.userId });
      } else {
        currentMinPos.ideas -= 1;
        return addDoc(collections.ideas, { titulo: title, notas: notes || '', prioridad: false, posicion: currentMinPos.ideas, archivada: false, creadoEn: serverTimestamp(), userId: appState.userId });
      }
    });

    if (writePromises.length === 0) {
      throw new Error('No voice items were parsed from transcript');
    }

    await Promise.all(writePromises);

    clearTimeout(timeoutId);
    if (processingToast) {
      processingToast.remove();
      processingToast = null;
    }

    if (overlay) {
      overlay.classList.remove('analyzing');
      overlay.classList.remove('active');
    }
    if (statusEl) statusEl.textContent = 'Escuchando...';

    const message = items.length === 1 ? `Añadido a ${mainModule}` : `${items.length} elementos añadidos`;
    showVoiceToast(message, text, mainModule, null);
    switchTab(mainModule);
  } catch (err) {
    console.error('Error processing voice capture:', err);
    clearTimeout(timeoutId);
    if (processingToast) {
      processingToast.remove();
      processingToast = null;
    }
    showToast('Error al procesar voz', 'error');
    if (overlay) {
      overlay.classList.remove('analyzing');
      overlay.classList.remove('active');
    }
    if (statusEl) statusEl.textContent = 'Escuchando...';
  }
}

async function categorizeWithLLM(text) {
  const API_KEY = import.meta.env.VITE_OPENROUTER_API_KEY;
  if (!API_KEY) return categorizeInputHeuristic(text);

  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openrouter/free",
        messages: [{ 
          role: "system", 
          content: "You are a smart task organizer. For compras (shopping lists): return {category: 'compras', items: ['Item 1', 'Item 2', ...]}. If the user lists many items even without commas or 'and', split them (e.g., 'pan huevo leche' -> ['Pan', 'Huevo', 'Leche']). For tareas: return {category: 'tareas', items: [{title: 'Action', notes: 'Detail'}]}. For ideas: return {category: 'ideas', items: [{title: 'Summary', notes: 'Full original text'}]}. ONLY return the JSON object." 
        }, { 
          role: "user", 
          content: `Analyze this text and categorize it: "${text}". Examples: 'comprar pan huevo leche' -> {"category": "compras", "items": ["Pan", "Huevo", "Leche"]}. 'recordar llamar a juan mañana' -> {"category": "tareas", "items": [{"title": "Llamar a Juan", "notes": "Mañana"}]}.` 
        }]
      })
    });
    const data = await response.json();
    const content = data.choices[0].message.content;
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("No JSON found");
    const result = JSON.parse(jsonMatch[0]);
    return result;
  } catch (e) {
    return categorizeInputHeuristic(text);
  }
}

function containsWholeWord(text, wordsList) {
  return wordsList.some(word => {
    const escapedWord = word.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`(?:^|[^a-záéíóúüñA-ZÁÉÍÓÚÜÑ])${escapedWord}(?:$|[^a-záéíóúüñA-ZÁÉÍÓÚÜÑ])`, 'i');
    return regex.test(text);
  });
}

function categorizeInputHeuristic(text) {
  const t = text.toLowerCase().trim();

  const ideaIndicators = [
    'idea de', 'idea para', 'idea sobre', 'mi idea', 
    'ocurrio', 'ocurrió', 'pensamiento', 'reflexion', 'reflexión', 
    'notas de', 'nota de', 'anotación', 'anotacion', 
    'recordar que', 'pensar en'
  ];

  const shoppingKeywords = [
    'comprar', 'compra', 'compras', 'traer', 'supermercado', 'despensa', 
    'tienda', 'almacen', 'almacén', 'fruteria', 'frutería', 'verduleria', 
    'verdulería', 'carniceria', 'carnicería', 'panaderia', 'panadería', 
    'botica', 'farmacia'
  ];

  const taskKeywords = [
    'mejorar', 'crear', 'diseñar', 'desarrollar', 'hacer', 'llamar', 'revisar', 'enviar', 
    'programar', 'preparar', 'escribir', 'terminar', 'actualizar', 'arreglar', 'corregir', 
    'agregar', 'añadir', 'configurar', 'implementar', 'maquetar', 'buscar', 'estudiar', 
    'aprender', 'investigar', 'limpiar', 'ordenar', 'organizar', 'probar', 'verificar', 
    'validar', 'analizar', 'completar', 'instalar', 'subir', 'publicar', 'cambiar', 
    'eliminar', 'borrar', 'resolver', 'reparar', 'optimizar', 'integrar', 'desplegar', 
    'testear',
    'mejora', 'crea', 'diseña', 'desarrolla', 'haz', 'llama', 'revisa', 'envía', 'envia',
    'programa', 'prepara', 'escribe', 'termina', 'actualiza', 'arregla', 'corrige', 
    'agrega', 'añade', 'configura', 'implementa', 'maqueta', 'busca', 'estudia', 
    'aprende', 'investiga', 'limpia', 'ordena', 'organiza', 'verifica', 
    'valida', 'analiza', 'completa', 'instala', 'sube', 'publica', 'cambia', 
    'elimina', 'borra', 'resuelve', 'repara', 'optimiza', 'integra', 'despliega',
    'tengo que', 'debo', 'hay que', 'toca', 'pendiente',
    'dejar', 'deja', 'poner', 'pon', 'llevar', 'lleva', 'guardar', 'guarda', 'sacar', 'saca'
  ];

  let module = 'ideas';
  let subcat = null;

  if (ideaIndicators.some(ind => t.includes(ind))) {
    module = 'ideas';
    subcat = null;
  } else if (containsWholeWord(t, shoppingKeywords)) {
    module = 'compras';
    subcat = 'supermercado';
  } else if (containsWholeWord(t, taskKeywords)) {
    module = 'tareas';
    subcat = false;
  } else if (containsWholeWord(t, ['necesito', 'falta', 'faltan'])) {
    module = 'compras';
    subcat = 'supermercado';
  }

  const cleanedText = cleanVoiceText(text);
  const separatedItems = splitIntoItems(cleanedText, module);
  if (separatedItems.length > 1) {
    return { module, subcat, items: separatedItems.map(item => ({ title: cleanVoiceText(item), notes: '' })) };
  }

  // Para ideas: guardar texto completo en notes y crear resumen de 4 palabras
  if (module === 'ideas') {
    const words = text.split(' ').slice(0, 4).join(' ');
    const summary = words.charAt(0).toUpperCase() + words.slice(1);
    return { 
      module, 
      subcat: null, 
      items: [{ 
        title: summary || 'Nueva idea', 
        notes: text
      }] 
    };
  }

  if (module !== 'compras') {
    const separators = [
      { char: ',', maxPos: 40 },
      { char: '.', maxPos: 50 },
      { char: '-', maxPos: 40 },
      { char: 'porque', maxPos: 45, isWord: true },
      { char: 'para', maxPos: 35, isWord: true },
      { char: 'sobre', maxPos: 35, isWord: true },
      { char: 'ya que', maxPos: 40, isWord: true },
      { char: 'pues', maxPos: 35, isWord: true }
    ];
    
    let splitPos = -1;
    let separator = '';
    
    for (const sep of separators) {
      let pos;
      if (sep.isWord) {
        pos = text.toLowerCase().indexOf(' ' + sep.char + ' ');
      } else {
        pos = text.indexOf(sep.char);
      }
      
      if (pos > 5 && pos < sep.maxPos) {
        splitPos = pos;
        separator = sep.char;
        break;
      }
    }

    if (splitPos > 0) {
      const title = text.substring(0, splitPos).trim();
      const notes = text.substring(splitPos + (separator.length > 1 ? separator.length + 2 : 1)).trim();
      return { 
        module, 
        subcat, 
        items: [{ title: cleanVoiceText(title), notes: cleanVoiceText(notes) }] 
      };
    }
  }

  return { module, subcat, items: [{ title: cleanVoiceText(text), notes: '' }] };
}

function showVoiceToast(message, originalText, category, itemId) {
  // Simplification: just a standard toast for now or basic version
  showToast(`${message}: "${originalText}"`, 'success');
}
