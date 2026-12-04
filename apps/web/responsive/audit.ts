import type { Page } from "@playwright/test";
import { scrollAllowlist } from "./allowlist";

/** Kinds of layout violation the audit reports. */
export type ViolationKind =
  | "document-overflow"
  | "control-outside-viewport"
  | "content-outside-viewport"
  | "scroll-container-outside-viewport"
  | "control-unreachable-in-scroll-container"
  | "amount-wrapped";

/** One layout violation, described well enough to find the element without opening a browser. */
export type Violation = { kind: ViolationKind; element: string; detail: string };

/**
 * Measures the current page and returns its horizontal layout violations:
 * (a) the document scrolls horizontally (reports the outermost elements sticking out);
 * (b) a visible interactive control lies partly outside the viewport, unless inside an allowlisted scroll container;
 * (c) an allowlisted scroll container itself sticks out of the viewport.
 * Controls entirely off-screen (closed drawers, skip links) are not "partly outside" and are ignored.
 */
export async function auditLayout(page: Page): Promise<Violation[]> {
  const allow = scrollAllowlist.map((entry) => entry.selector);
  return page.evaluate((allowSelectors) => {
    const doc = document.documentElement;
    const vw = doc.clientWidth;
    const out: { kind: string; element: string; detail: string }[] = [];
    const describe = (el: Element) => {
      const r = el.getBoundingClientRect();
      const name = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 50);
      const cls = typeof el.className === "string" ? el.className.trim().replace(/\s+/g, ".").slice(0, 90) : "";
      const testId = el.getAttribute("data-testid");
      return `<${el.tagName.toLowerCase()}${el.getAttribute("role") ? ` role=${el.getAttribute("role")}` : ""}${testId ? ` data-testid=${testId}` : ""}${cls ? ` class=.${cls}` : ""}> "${name}" rect[x=${Math.round(r.left)},w=${Math.round(r.width)},right=${Math.round(r.right)}]`;
    };
    const inAllowlisted = (el: Element) => allowSelectors.some((selector) => el.closest(selector));
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      for (let node: Element | null = el; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (node.tagName === "DETAILS" && !node.hasAttribute("open") && !el.closest("summary")) return false;
        if (style.display === "none" || style.visibility === "hidden" || node.hasAttribute("inert") || node.getAttribute("aria-hidden") === "true") return false;
      }
      return true;
    };
    const sticksOut = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.right > vw + 1 || r.left < -1);
    };

    if (doc.scrollWidth > vw + 1) {
      const escapers = [...document.body.querySelectorAll("*")].filter((el) => visible(el) && sticksOut(el) && !inAllowlisted(el));
      const outermost = escapers.filter((el) => !el.parentElement || !escapers.includes(el.parentElement)).slice(0, 8);
      out.push({ kind: "document-overflow", element: "document", detail: `scrollWidth=${doc.scrollWidth} > clientWidth=${vw}` });
      for (const el of outermost) out.push({ kind: "document-overflow", element: describe(el), detail: "sticks out of the viewport" });
    }

    for (const selector of allowSelectors) {
      for (const el of document.querySelectorAll(selector)) {
        if (visible(el) && sticksOut(el)) out.push({ kind: "scroll-container-outside-viewport", element: describe(el), detail: `allowlisted container (${selector}) is wider than the viewport` });
      }
    }

    // Overflow can be clipped by an ancestor (scrollWidth stays equal to clientWidth), so every visible element is checked, not only controls.
    const content = [...document.body.querySelectorAll("*")].filter((el) => {
      if (!visible(el) || inAllowlisted(el) || getComputedStyle(el).opacity === "0") return false;
      const r = el.getBoundingClientRect();
      return (r.right > vw + 1 && r.left < vw - 1) || (r.left < -1 && r.right > 1);
    });
    for (const el of content.filter((el) => !el.parentElement || !content.includes(el.parentElement)).slice(0, 12)) {
      out.push({ kind: "content-outside-viewport", element: describe(el), detail: `visible element extends past the viewport (width ${vw}), possibly clipped by an ancestor` });
    }

    const controls = document.querySelectorAll("a[href], button, input, select, textarea, [role=button], [tabindex]:not([tabindex='-1'])");
    for (const el of controls) {
      if (!visible(el) || inAllowlisted(el)) continue;
      const r = el.getBoundingClientRect();
      const partly = (r.left < -1 && r.right > 1) || (r.right > vw + 1 && r.left < vw - 1);
      if (partly) out.push({ kind: "control-outside-viewport", element: describe(el), detail: `viewport width ${vw}` });
    }

    // Money tokens must never break mid-token: a text node that is exactly an amount has to lay out on one line.
    const money = /^[-+]?(MX|US|CA)?\$[\d,]+(\.\d+)?( [A-Z]{3})?$/;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? "";
      const parent = node.parentElement;
      if (!parent || !money.test(text) || !visible(parent)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      if (lines > 1) out.push({ kind: "amount-wrapped", element: describe(parent), detail: `amount "${text}" wraps over ${lines} lines` });
    }

    // Controls inside an intentional scroll container must be reachable by scrolling it.
    for (const el of controls) {
      if (!visible(el) || !allowSelectors.some((selector) => el.closest(selector))) continue;
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.right > vw + 1) out.push({ kind: "control-unreachable-in-scroll-container", element: describe(el), detail: `still outside the viewport after scrolling it into view (width ${vw})` });
    }
    return out as { kind: ViolationKind; element: string; detail: string }[];
  }, allow);
}
