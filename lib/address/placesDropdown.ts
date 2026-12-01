/**
 * The ONE place that makes Google's Places suggestion dropdown clickable
 * everywhere in the app (FT2-6A, round 4).
 *
 * Google's legacy widget appends its `.pac-container` to <body>, outside any
 * React tree, and commits a suggestion through the INPUT'S BLUR after the
 * pointer went down on a hovered row (see placesAutocomplete.ts). Verified in
 * real Chrome with the real widget (round 4):
 *   - plain page ...................................... one click selects
 *   - a capture-phase mousedown preventDefault ......... nothing selected
 *     (round 2 — this is what the client's deployment still runs)
 *   - <body style="pointer-events:none"> ............... nothing selected
 *     (what a modal Radix Dialog/Popover/DropdownMenu does while open — the
 *     dropdown inherits it because it lives on <body>)
 *   - same + `.pac-container{pointer-events:auto}` ..... one click selects
 *
 * So three rules, enforced centrally:
 *   1. app/globals.css gives `.pac-container` `pointer-events: auto` and a
 *      z-index above every overlay (dialogs are z-[9999], popovers z-[10001];
 *      Google's default is 1000, i.e. hidden behind a dialog).
 *   2. Nothing may cancel a press inside `.pac-container`.
 *   3. Dialog/Popover content treats a press in the dropdown as "inside": a
 *      modal layer must not close (and unmount the input) on it.
 */
export const PLACES_DROPDOWN_SELECTOR = '.pac-container'

/** z-index the global CSS rule gives the dropdown (above Dialog 9999 / Popover 10001). */
export const PLACES_DROPDOWN_Z_INDEX = 2147483000

export function isInPlacesDropdown(target: EventTarget | null | undefined): boolean {
  const element = target as (Element & { closest?: unknown }) | null | undefined
  if (!element || typeof element.closest !== 'function') return false
  return Boolean((element as Element).closest(PLACES_DROPDOWN_SELECTOR))
}

type OutsideEvent = { target: EventTarget | null; preventDefault: () => void }

/**
 * Wrap a Radix `onPointerDownOutside` / `onInteractOutside` / `onFocusOutside`
 * handler so a press in the Places dropdown never dismisses the layer the
 * address input lives in. The caller's handler still runs for every other
 * outside interaction.
 */
export function keepOpenOnPlacesDropdown<E extends OutsideEvent>(
  handler?: (event: E) => void,
): (event: E) => void {
  return (event: E) => {
    if (isInPlacesDropdown(event.target)) {
      event.preventDefault()
      return
    }
    handler?.(event)
  }
}
