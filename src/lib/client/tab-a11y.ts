import type { KeyboardEvent } from "react";

/**
 * Implements WAI-ARIA Tabs keyboard navigation (ArrowLeft, ArrowRight, Home, End)
 * and moves focus to the newly activated tab button.
 */
export function handleTabListKeyDown<T extends string>(
  event: KeyboardEvent<HTMLElement>,
  orderedKeys: readonly T[],
  currentKey: T,
  onSelect: (nextKey: T) => void
) {
  const idx = orderedKeys.indexOf(currentKey);
  if (idx < 0) return;

  let nextIdx: number | null = null;
  if (event.key === "ArrowRight") {
    nextIdx = (idx + 1) % orderedKeys.length;
  } else if (event.key === "ArrowLeft") {
    nextIdx = (idx - 1 + orderedKeys.length) % orderedKeys.length;
  } else if (event.key === "Home") {
    nextIdx = 0;
  } else if (event.key === "End") {
    nextIdx = orderedKeys.length - 1;
  } else {
    return;
  }

  event.preventDefault();
  onSelect(orderedKeys[nextIdx]);

  const tablist = event.currentTarget.closest('[role="tablist"]');
  if (tablist) {
    const tabs = tablist.querySelectorAll<HTMLElement>('[role="tab"]');
    tabs[nextIdx]?.focus();
  }
}
