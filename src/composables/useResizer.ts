import { Ref, ref } from "vue";
import { useEventListener } from "@vueuse/core";

const MIN_WIDTH = 160;

/**
 * Lets the user change the width of `target` by dragging `handle`.
 * The width is written straight to the element's style.
 */
export const useResizer = (
  target: Ref<HTMLElement | undefined>,
  handle: Ref<HTMLElement | undefined>
) => {
  const isResizing = ref(false);
  let startX = 0;
  let startWidth = 0;

  useEventListener(handle, "pointerdown", (e: PointerEvent) => {
    if (!target.value || !handle.value) return;
    isResizing.value = true;
    startX = e.clientX;
    startWidth = target.value.getBoundingClientRect().width;
    handle.value.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  useEventListener(handle, "pointermove", (e: PointerEvent) => {
    if (!isResizing.value || !target.value) return;
    const width = Math.max(MIN_WIDTH, startWidth + e.clientX - startX);
    target.value.style.width = `${width}px`;
  });

  const stop = (e: PointerEvent) => {
    isResizing.value = false;
    handle.value?.releasePointerCapture?.(e.pointerId);
  };
  useEventListener(handle, "pointerup", stop);
  useEventListener(handle, "pointercancel", stop);

  return { isResizing };
};
