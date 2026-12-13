/**
 * The renderer on an e-ink screen (#309): the wet layer kept shown between
 * strokes and emptied, instead of hidden and shown again at every stroke;
 * and the desk one of the panel's greys, each page with a crisp line round
 * it instead of a soft shadow (`canvas/eink-paper.ts`).
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DocumentLayout } from "../../src/canvas/page-layout";
import { Renderer } from "../../src/canvas/renderer";
import { blankPage, emptyDocument } from "../../src/model/document";
import { DrawLog, LoggedPath2D } from "./draw-log";

const HIDE = "wet.classList + goodobsidian-wet-hidden";
const SHOW = "wet.classList - goodobsidian-wet-hidden";

let log: DrawLog;

beforeEach(() => {
  log = new DrawLog();
});

function renderer(): Renderer {
  const r = new Renderer(log.canvas("bd"), log.canvas("dry"), log.canvas("wet"), false);
  r.resize(800, 600, 1);
  return r;
}

/** The wet layer's class changes logged since `from`. */
function shows(from: number): string[] {
  return log.lines.slice(from).filter((line) => line === HIDE || line === SHOW);
}

describe("the wet layer on an e-ink screen", () => {
  it("is hidden between strokes by default", () => {
    const r = renderer();
    expect(log.lines).toContain(HIDE);
    const from = log.lines.length;
    r.clearWet();
    expect(shows(from)).toEqual([HIDE]);
  });

  it("stays shown, emptied, while kept shown", () => {
    const r = renderer();
    const from = log.lines.length;
    r.keepWetShown(true);
    r.clearWet();
    r.clearWet();
    expect(shows(from)).toEqual([SHOW, SHOW, SHOW]);
  });

  it("hides again once it is no longer kept shown", () => {
    const r = renderer();
    r.keepWetShown(true);
    const from = log.lines.length;
    r.keepWetShown(false);
    expect(shows(from)).toEqual([HIDE]);
  });
});

describe("the desk on an e-ink screen", () => {
  const globals = globalThis as unknown as Record<string, unknown>;

  beforeEach(() => {
    globals.Path2D = LoggedPath2D;
    globals.createEl = () => log.canvas();
  });

  afterEach(() => {
    delete globals.Path2D;
    delete globals.createEl;
  });

  const LAYOUT: DocumentLayout = {
    boxes: [{ index: 0, id: "p0", x: 100, y: 50, width: 600, height: 400 }],
    width: 800,
    height: 500,
    direction: "vertical",
    fitWidth: 800,
  };

  /** The dry layer's desk pass, painted once with e-ink `on`, up to the page's paper. */
  function deskPass(on: boolean, renderer?: Renderer): string[] {
    const doc = emptyDocument(800);
    doc.pages = [blankPage("p0", { width: 600, height: 400 })];
    const r =
      renderer ?? new Renderer(log.canvas("bd"), log.canvas("dry"), log.canvas("wet"), false);
    if (!renderer) {
      r.resize(800, 600, 1);
      r.setLayout(LAYOUT);
    }
    r.drawForEink(on);
    r.setViewport({ scrollY: 0, scale: 1, width: 800 }, 0);
    const from = log.lines.length;
    r.renderDocument(doc, false);
    const dry = log.lines.slice(from).filter((line) => line.startsWith("dry "));
    const paper = dry.findIndex((line) => line.startsWith("dry fillRect 100,50"));
    return dry.slice(0, paper);
  }

  it("draws a soft shadow under the page by default", () => {
    const pass = deskPass(false);
    expect(pass[0]).toMatch(/^dry fillRect 0,0 800,0 800,600 0,600 \{fillStyle=#3b3e45/);
    expect(pass.some((line) => line.startsWith("dry drawImage"))).toBe(true);
    expect(pass.some((line) => line.startsWith("dry strokeRect"))).toBe(false);
  });

  it("draws the desk in one of the panel's greys, and a crisp line round the page", () => {
    const pass = deskPass(true);
    expect(pass).toEqual([
      "dry fillRect 0,0 800,0 800,600 0,600 {fillStyle=#444444}",
      "dry strokeRect 99.5,49.5 700.5,49.5 700.5,450.5 99.5,450.5 {fillStyle=#444444 strokeStyle=#ffffff}",
    ]);
  });

  it("paints the desk again when the setting changes", () => {
    const r = new Renderer(log.canvas("bd"), log.canvas("dry"), log.canvas("wet"), false);
    r.resize(800, 600, 1);
    r.setLayout(LAYOUT);
    deskPass(false, r);
    expect(deskPass(true, r)[0]).toContain("fillStyle=#444444");
    expect(deskPass(false, r)[0]).toContain("fillStyle=#3b3e45");
  });

  it("keeps the wet layer shown as well", () => {
    const r = renderer();
    const from = log.lines.length;
    r.drawForEink(true);
    r.clearWet();
    expect(shows(from)).toEqual([SHOW, SHOW]);
  });
});
