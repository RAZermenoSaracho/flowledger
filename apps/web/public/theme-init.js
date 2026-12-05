/* global window, document */
/* Applies the saved theme before first paint. Keep the storage key and logic in sync with src/hooks/useTheme.tsx. */
(function () {
  var dark = false;
  try {
    var pref = window.localStorage.getItem("flowledger.theme");
    dark = pref === "dark" || ((pref !== "light") && window.matchMedia("(prefers-color-scheme: dark)").matches);
  } catch {
    // Storage can be blocked; fall back to the light default.
  }
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
})();
