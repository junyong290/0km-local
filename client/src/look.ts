import { reactive, watch } from 'vue';
import { useStudio } from './store';

export const lookPreferences = reactive({ invertX: true, invertY: true, sensitivity: 1 });
let owner = '';
export function selectLookOwner(userId?: string | null) {
  const key = 'zerokm-look-v52-' + (userId || 'guest');
  if (key === owner) return;
  owner = key;
  let saved: Partial<typeof lookPreferences> = {};
  try {
    saved = JSON.parse(localStorage.getItem(key) || '{}') || {};
  } catch {}
  lookPreferences.invertX = saved.invertX !== false;
  lookPreferences.invertY = saved.invertY !== false;
  lookPreferences.sensitivity =
    typeof saved.sensitivity === 'number' ? Math.max(0.4, Math.min(2, saved.sensitivity)) : 1;
}
export function saveLookPreferences() {
  try {
    localStorage.setItem(owner, JSON.stringify(lookPreferences));
  } catch {}
}
/** Handle one primary finger or left mouse button on the WebGL surface; HUD events stay in the DOM. */
export function bindLook(
  canvas: HTMLCanvasElement,
  handlers: {
    enabled: () => boolean;
    hold?: () => void;
    release?: () => void;
    drag: (dx: number, dy: number) => void;
    click?: (event: PointerEvent) => void;
  },
) {
  const life = new AbortController();
  const store = useStudio();
  const stopOwner = watch(() => store.me?.id, selectLookOwner, { immediate: true });
  const options = { signal: life.signal };
  let pointer = -1,
    startX = 0,
    startY = 0,
    x = 0,
    y = 0,
    dragging = false;
  function stop() {
    const previous = pointer;
    pointer = -1;
    dragging = false;
    if (previous >= 0) handlers.release?.();
    if (previous >= 0 && canvas.hasPointerCapture(previous)) canvas.releasePointerCapture(previous);
  }
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (
        pointer >= 0 ||
        event.button !== 0 ||
        (event.pointerType !== 'touch' && !event.isPrimary) ||
        !handlers.enabled()
      )
        return;
      pointer = event.pointerId;
      x = startX = event.clientX;
      y = startY = event.clientY;
      dragging = false;
      canvas.setPointerCapture(pointer);
      handlers.hold?.();
    },
    options,
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerId !== pointer || !handlers.enabled()) return;
      if (!dragging && Math.hypot(event.clientX - startX, event.clientY - startY) < 5) return;
      dragging = true;
      handlers.drag(
        (event.clientX - x) * lookPreferences.sensitivity * (lookPreferences.invertX ? -1 : 1),
        (event.clientY - y) * lookPreferences.sensitivity * (lookPreferences.invertY ? -1 : 1),
      );
      x = event.clientX;
      y = event.clientY;
    },
    options,
  );
  canvas.addEventListener(
    'pointerup',
    (event) => {
      if (event.pointerId !== pointer) return;
      const click =
        handlers.enabled() &&
        !dragging &&
        Math.hypot(event.clientX - startX, event.clientY - startY) < 5;
      stop();
      if (click) handlers.click?.(event);
    },
    options,
  );
  for (const type of ['pointercancel', 'lostpointercapture'])
    canvas.addEventListener(
      type,
      (event) => {
        if ((event as PointerEvent).pointerId === pointer) stop();
      },
      options,
    );
  canvas.addEventListener(
    'wheel',
    (event) => {
      if (handlers.enabled()) event.preventDefault();
    },
    { ...options, passive: false },
  );
  window.addEventListener('blur', stop, options);
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) stop();
    },
    options,
  );
  return {
    stop,
    dispose() {
      stopOwner();
      stop();
      life.abort();
    },
  };
}
