/**
 * styles.css — rounded scrollable containers keep their scrollbars clear of
 * curved corners on both iPadOS WKWebView and desktop Chromium via nested
 * scroll wrappers and inset scrollbar tracks.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

function ruleBody(exactSelector: string): string {
  const bodies: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1].split(",").map((s) => s.trim());
    if (selectors.includes(exactSelector)) bodies.push(match[2]);
  }
  return bodies.join("\n");
}

describe("rounded container scrollbars", () => {
  it("clips the outer PageSidebar shell and scrolls inside .goodobsidian-pagesidebar-scroll", () => {
    const shell = ruleBody(".goodobsidian-pagesidebar");
    expect(shell).toMatch(/overflow:\s*hidden/);
    expect(shell).not.toMatch(/overflow-y:\s*auto/);
    const inner = ruleBody(".goodobsidian-pagesidebar-scroll");
    expect(inner).toMatch(/overflow-y:\s*auto/);
    expect(inner).toMatch(/margin-bottom:\s*8px/);
  });

  it("clips the outer More menu shell and scrolls inside .goodobsidian-more-body", () => {
    const shell = ruleBody(".goodobsidian-more");
    expect(shell).toMatch(/overflow:\s*hidden/);
    expect(shell).not.toMatch(/overflow-y:\s*auto/);
    const inner = ruleBody(".goodobsidian-more-body");
    expect(inner).toMatch(/overflow-y:\s*auto/);
    expect(inner).toMatch(/flex:\s*1 1 auto/);
    expect(inner).toMatch(/min-height:\s*0/);
    expect(inner).toMatch(/touch-action:\s*pan-y/);
    expect(ruleBody(".goodobsidian-more > *")).not.toMatch(/flex-shrink:\s*0/);
    expect(ruleBody(".goodobsidian-more-body > *")).toMatch(/flex-shrink:\s*0/);
  });

  it("insets popover and search list scroll containers away from rounded corners", () => {
    expect(ruleBody(".goodobsidian-popover-body")).toMatch(/margin-block:\s*8px/);
    expect(ruleBody(".goodobsidian-searchpanel-list")).toMatch(/margin-bottom:\s*8px/);
  });
});
