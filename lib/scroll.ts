export type ScrollPosition = { left: number; top: number };

/**
 * Chooses the motion for a scroll the app starts within the current view.
 * @returns {"smooth" | "instant"} `"instant"` when the reader prefers reduced motion; otherwise `"smooth"`.
 * @example node.scrollTo({ top: 0, behavior: scrollMotion() });
 */
export function scrollMotion(): "smooth" | "instant" {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "instant"
    : "smooth";
}

/**
 * Scrolls one container until an element sits just below its top edge, leaving outer scrollers in place.
 * @param scroller Container to scroll.
 * @param element Descendant to bring to the top.
 * @returns {void} Nothing; a container that cannot scroll far enough stops at its end.
 * @example scrollToElement(workspace, form);
 */
export function scrollToElement(
  scroller: HTMLElement,
  element: HTMLElement,
): void {
  scroller.scrollTo({
    top:
      scroller.scrollTop +
      element.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top -
      scroller.clientTop -
      16,
    behavior: scrollMotion(),
  });
}

/**
 * Focuses a control and brings it into view without the browser's immediate focus jump.
 * @param control Control that receives focus.
 * @param block Vertical placement; `"nearest"` leaves a visible control where it is.
 * @param target Element to reveal, such as the field that also holds the control's label.
 * @returns {void} Nothing.
 * @example focusAndReveal(input, "nearest", input.closest<HTMLElement>("[data-slot=field]") ?? input);
 */
export function focusAndReveal(
  control: HTMLElement,
  block: "center" | "nearest" = "center",
  target: HTMLElement = control,
): void {
  control.focus({ preventScroll: true });
  target.scrollIntoView({ block, inline: "nearest", behavior: scrollMotion() });
}

/**
 * Replays a scroll that already happened, so positions set by a library can still animate.
 * Call it before the browser paints.
 * @param scroller Container resting at its final position.
 * @param start Position it had before the move.
 * @returns {boolean} True when an animation started; false when nothing moved or motion is reduced.
 * @example const start = { left: node.scrollLeft, top: node.scrollTop }; jump(); replayScroll(node, start);
 */
export function replayScroll(
  scroller: HTMLElement,
  start: ScrollPosition,
): boolean {
  const end = { left: scroller.scrollLeft, top: scroller.scrollTop };
  const moved =
    Math.abs(end.left - start.left) >= 1 || Math.abs(end.top - start.top) >= 1;
  if (!moved || scrollMotion() === "instant") return false;
  scroller.scrollTo({ ...start, behavior: "instant" });
  scroller.scrollTo({ ...end, behavior: "smooth" });
  return true;
}
