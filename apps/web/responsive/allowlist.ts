/**
 * Intentional component-level horizontal scroll containers. A control inside one of these may extend past the
 * viewport (the user reaches it by scrolling the container), but the container itself must still fit the viewport.
 * Add an entry only for a container whose scrolling is a deliberate design choice, never to silence a layout bug.
 */
export const scrollAllowlist: { selector: string; reason: string }[] = [
  { selector: ".overflow-x-auto", reason: "Wide tables and tab strips scroll inside their own wrapper by design." },
  { selector: ".overflow-x-scroll", reason: "Same as .overflow-x-auto." },
  { selector: ".cm-editor", reason: "The code editor scrolls long lines internally." },
  { selector: ".recharts-wrapper", reason: "Charts size to their container and clip their own tooltips." }
];
