/**
 * Dark-mode lift for the hand-drawn home illustrations (black ink + yellow fill on transparent PNGs).
 *
 * out = colour + 1 − luminance: black lines become white, white stays white, and the yellow fill keeps
 * its hue (invert + hue-rotate turned it muddy brown, 2026-12-11 dark-mode review). The CSS that uses it
 * applies `filter:url(#id)` only under `.dark`, so light mode renders the artwork untouched.
 * Absolutely positioned so it never takes a grid cell or gap in the parent layout.
 */
export default function LineArtDarkFilter({ id }: { id: string }) {
  return <svg aria-hidden="true" focusable="false" width="0" height="0" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
    <filter id={id} colorInterpolationFilters="sRGB">
      <feColorMatrix type="matrix" values="0.7874 -0.7152 -0.0722 0 1  -0.2126 0.2848 -0.0722 0 1  -0.2126 -0.7152 0.9278 0 1  0 0 0 1 0" />
    </filter>
  </svg>;
}
