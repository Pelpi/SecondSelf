import type { MouseEvent } from "react";

/**
 * Shared-element "opening a volume" transition. Only the clicked item gets the view-transition
 * name, so a document listed twice on a page never breaks the transition. The document page
 * gives its title the same name. Browsers without the View Transitions API just navigate.
 */
export const VT_TITLE = "doc-title";

export function markOpening(e: MouseEvent<HTMLElement>) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  document.querySelectorAll<HTMLElement>("[data-vt-title]").forEach((el) => { el.style.viewTransitionName = ""; });
  const t = e.currentTarget.querySelector<HTMLElement>("[data-vt-title]");
  if (t) t.style.viewTransitionName = VT_TITLE;
}
