import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const script = readFileSync(resolve(__dirname, "../../public/theme-init.js"), "utf8");

function runWith(stored: string | null, systemDark: boolean) {
  localStorage.clear();
  if (stored !== null) localStorage.setItem("flowledger.theme", stored);
  window.matchMedia = ((query: string) => ({ matches: systemDark && query.includes("dark") })) as typeof window.matchMedia;
  new Function(script)();
}

describe("theme-init.js", () => {
  beforeEach(() => {
    document.documentElement.classList.remove("dark");
    document.documentElement.style.colorScheme = "";
  });

  it.each([
    ["dark", false, true],
    ["light", true, false],
    ["system", true, true],
    ["system", false, false],
    [null, true, true],
    ["bogus", false, false]
  ])("stored %s, system dark %s -> dark %s", (stored, systemDark, expectDark) => {
    runWith(stored, systemDark);

    expect(document.documentElement.classList.contains("dark")).toBe(expectDark);
    expect(document.documentElement.style.colorScheme).toBe(expectDark ? "dark" : "light");
  });
});
