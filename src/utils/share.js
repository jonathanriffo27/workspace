import { Capacitor } from '@capacitor/core';
import { formatDate } from './formatting.js';
import { showToast } from '../ui/components/toast.js';

export async function copyTextToClipboard(text) {
  if (!text) return false;

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      // Fallback a execCommand abajo
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.cssText = 'position:fixed;top:-9999px;left:-9999px;font-size:16px;opacity:0;';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch (err) {
    console.error('Clipboard copy failed:', err);
    return false;
  }
}

export function formatItemsAsMessage(items, { title = '', preferPending = true } = {}) {
  if (!Array.isArray(items) || items.length === 0) return '';

  const isDone = (item) => !!(item.completado !== undefined ? item.completado : item.archivada);
  const pending = preferPending ? items.filter((i) => !isDone(i)) : items;
  const targetItems = pending.length > 0 ? pending : items;

  const lines = targetItems
    .map((item) => {
      const label = (item.nombre || item.titulo || '').trim();
      if (!label) return null;
      const due = item.fechaLimite ? ` (${formatDate(item.fechaLimite)})` : '';
      return `• ${label}${due}`;
    })
    .filter(Boolean);

  if (lines.length === 0) return '';
  return title ? `${title}:\n${lines.join('\n')}` : lines.join('\n');
}

export async function shareListItems(items, { title = 'Lista', preferPending = true } = {}) {
  const text = formatItemsAsMessage(items, { title, preferPending });
  if (!text) {
    showToast('No hay elementos para compartir', 'info');
    return false;
  }

  if (Capacitor.isNativePlatform()) {
    try {
      const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
      await Haptics.impact({ style: ImpactStyle.Light });
    } catch (e) {}

    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({
        title,
        text,
        dialogTitle: `Compartir ${title}`
      });
      return true;
    } catch (err) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('cancel')) return false;
      const copied = await copyTextToClipboard(text);
      if (copied) {
        showToast('Lista copiada al portapapeles', 'success');
        return true;
      }
      showToast('Error al compartir lista', 'error');
      return false;
    }
  }

  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return true;
    } catch (err) {
      if (err?.name === 'AbortError') return false;
    }
  }

  const copied = await copyTextToClipboard(text);
  if (copied) {
    showToast('Lista copiada al portapapeles', 'success');
    return true;
  }
  showToast('Error al copiar lista', 'error');
  return false;
}

export function bindStatLongPress(statsBar, onLongPressStat) {
  if (!statsBar || typeof onLongPressStat !== 'function') return () => false;

  let timer = null;
  let startX = 0;
  let startY = 0;
  let suppressClick = false;
  let pressedStat = null;

  const clearTimer = () => {
    clearTimeout(timer);
    timer = null;
  };

  const onStart = (e) => {
    const statItem = e.target.closest('.stat-item');
    if (!statItem) return;
    const touch = e.touches ? e.touches[0] : e;
    startX = touch.clientX;
    startY = touch.clientY;
    pressedStat = statItem;
    suppressClick = false;

    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      suppressClick = true;
      onLongPressStat(pressedStat);
      setTimeout(() => {
        suppressClick = false;
      }, 400);
    }, 600);
  };

  const onMove = (e) => {
    if (!timer) return;
    const touch = e.touches ? e.touches[0] : e;
    if (Math.abs(touch.clientX - startX) > 8 || Math.abs(touch.clientY - startY) > 8) {
      clearTimer();
    }
  };

  statsBar.addEventListener('mousedown', onStart);
  statsBar.addEventListener('touchstart', onStart, { passive: true });
  statsBar.addEventListener('mousemove', onMove);
  statsBar.addEventListener('touchmove', onMove, { passive: true });
  statsBar.addEventListener('mouseup', clearTimer);
  statsBar.addEventListener('mouseleave', clearTimer);
  statsBar.addEventListener('touchend', clearTimer);
  statsBar.addEventListener('touchcancel', clearTimer);

  return () => {
    if (suppressClick) {
      suppressClick = false;
      return true;
    }
    return false;
  };
}
