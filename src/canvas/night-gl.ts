/**
 * A PDF page in its night colours, on the graphics card.
 *
 * `invertPdfArea` (`./night`) darkens a painted PDF page with canvas blend
 * modes, and those can only turn lightness over: a blue title comes out pale.
 * This pass gives every pixel its own `nightPdfColor`, read from a table on
 * the graphics card.
 *
 * On the iPad the way to the card and back costs about 10 ms however small
 * the area, so a notebook has it done once for a whole page image, in the PDF
 * worker as the page is drawn (`pdf-worker.ts`), and its tiles draw that copy
 * (`night-copies.ts`). The pass here works on the pixels just painted, for a
 * page painted once (a preview, an embed) and until such a copy is there. The
 * true page image stays, for the eyedropper and exports.
 *
 * Where there is no WebGL 2, the caller falls back to `invertPdfArea`. A
 * context iPadOS has taken back (each time the app is left) is made anew.
 */

import { PDF_TABLE_SIZE, nightPdfTable } from "./night";

const VERTEX = `#version 300 es
out vec2 at;
uniform vec4 part;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  at = part.xy + corner * part.zw;
  gl_Position = vec4(corner.x * 2.0 - 1.0, 1.0 - corner.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision mediump sampler3D;
uniform sampler2D page;
uniform sampler3D night;
in vec2 at;
out vec4 color;
void main() {
  const float size = ${PDF_TABLE_SIZE}.0;
  vec3 day = texture(page, at).rgb;
  color = vec4(texture(night, day * ((size - 1.0) / size) + 0.5 / size).rgb, 1.0);
}`;

/** The canvas is kept this big between tiles; a larger one is given back after use. */
const KEEP_PIXELS = 1024 * 1024;
/** Contexts lost in a row before the pass rests. */
const MAX_FAILURES = 3;
/**
 * How long it rests, ms, before it asks for a context again. iPadOS refuses
 * one when memory is short and grants it later; a device without WebGL 2
 * says no at once, at no cost.
 */
const REST_MS = 30_000;

/**
 * Unused this long, ms, the memory of a pass is given back: here with its
 * context, in the PDF worker by drawing tiny images. After page-sized images
 * WebKit keeps their buffers whatever size the canvas is given: 100 MB on the iPad.
 */
export const NIGHT_IDLE_MS = 3000;

/** What the pass is made of: its shaders, and the table of colours, `size` steps a side. */
export interface NightKit {
  vertex: string;
  fragment: string;
  size: number;
  table: Uint8Array;
}

let kit: NightKit | null = null;

/** The one {@link NightKit}, worked out on first use. */
export function nightKit(): NightKit {
  kit ??= { vertex: VERTEX, fragment: FRAGMENT, size: PDF_TABLE_SIZE, table: nightPdfTable() };
  return kit;
}

interface Program<C = HTMLCanvasElement> {
  canvas: C;
  gl: WebGL2RenderingContext;
  part: WebGLUniformLocation | null;
  maxSize: number;
}

/**
 * What became of an area: `"done"`; `"again"`, the context failed on the way
 * and the area may hold either form, so the page must be painted afresh;
 * `"no"`, there is no context to be had now, and the area is as it was.
 * `"again"` comes a few times in a row at most, then it is `"no"`.
 */
export type NightPdfResult = "done" | "again" | "no";

export class NightPdfPass {
  private program: Program | null = null;
  /** Losses since the last page that came out. */
  private failures = 0;
  private restUntil = 0;
  private idle = 0;

  constructor(private readonly makeCanvas: () => HTMLCanvasElement) {}

  /**
   * Show the area `width` x `height` (page px, under `ctx`'s transform and
   * clip) in its night colours, in place.
   */
  paint(ctx: CanvasRenderingContext2D, width: number, height: number): NightPdfResult {
    const program = this.ready();
    if (!program) return "no";
    const box = deviceBox(ctx, width, height);
    if (!box) return "done";
    const { canvas, gl, part, maxSize } = program;
    const from = ctx.canvas;
    if (from.width > maxSize || from.height > maxSize) return "no";
    try {
      if (canvas.width < box.w) canvas.width = box.w;
      if (canvas.height < box.h) canvas.height = box.h;
      // Short of memory a browser hands out a smaller buffer than was asked for.
      if (gl.drawingBufferWidth < box.w || gl.drawingBufferHeight < box.h) return this.failed();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
      // Top left of the canvas, whose y runs up in WebGL.
      gl.viewport(0, gl.drawingBufferHeight - box.h, box.w, box.h);
      gl.uniform4f(
        part,
        box.x / from.width,
        box.y / from.height,
        box.w / from.width,
        box.h / from.height,
      );
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (gl.isContextLost()) return this.failed();
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(canvas, 0, 0, box.w, box.h, box.x, box.y, box.w, box.h);
      ctx.restore();
      if (gl.isContextLost()) return this.failed();
      this.failures = 0;
      if (canvas.width * canvas.height > KEEP_PIXELS) {
        canvas.width = canvas.height = 1;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      window.clearTimeout(this.idle);
      this.idle = window.setTimeout(() => this.release(), NIGHT_IDLE_MS);
      return "done";
    } catch {
      return this.failed();
    }
  }

  /** Give the graphics memory back; the next page makes it again. */
  release(): void {
    if (this.idle) window.clearTimeout(this.idle);
    const program = this.program;
    this.program = null;
    if (!program) return;
    program.gl.getExtension("WEBGL_lose_context")?.loseContext();
    program.canvas.width = program.canvas.height = 0;
  }

  private failed(): "again" {
    if (++this.failures >= MAX_FAILURES) this.rest();
    this.release();
    return "again";
  }

  private rest(): void {
    this.failures = 0;
    this.restUntil = performance.now() + REST_MS;
  }

  private ready(): Program | null {
    if (this.program && !this.program.gl.isContextLost()) return this.program;
    // Lost since the last page: no page was harmed, so it is no failure.
    if (this.program) this.release();
    if (performance.now() < this.restUntil) return null;
    try {
      this.program = makeNightProgram(this.makeCanvas(), nightKit());
    } catch {
      this.program = null;
    }
    if (!this.program) this.rest();
    return this.program;
  }
}

/** One for every page painted: a browser allows only so many contexts. */
export const nightPdfPass = new NightPdfPass(() => createEl("canvas"));

/** The part of the canvas the area lies on, in whole device px; `null` when it is off it. */
function deviceBox(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): { x: number; y: number; w: number; h: number } | null {
  const t = ctx.getTransform();
  const xs = [0, width * t.a, height * t.c, width * t.a + height * t.c].map((v) => v + t.e);
  const ys = [0, width * t.b, height * t.d, width * t.b + height * t.d].map((v) => v + t.f);
  const x = Math.max(0, Math.floor(Math.min(...xs)));
  const y = Math.max(0, Math.floor(Math.min(...ys)));
  const w = Math.min(ctx.canvas.width, Math.ceil(Math.max(...xs))) - x;
  const h = Math.min(ctx.canvas.height, Math.ceil(Math.max(...ys))) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/**
 * The night pass set up on `canvas`; `null` where WebGL 2 is refused.
 * Self-contained: the PDF worker runs it from its source text (`pdf-worker.ts`).
 */
export function makeNightProgram<C extends HTMLCanvasElement | OffscreenCanvas>(
  canvas: C,
  kit: NightKit,
): Program<C> | null {
  const gl: WebGL2RenderingContext | null = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, kit.vertex],
    [gl.FRAGMENT_SHADER, kit.fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.uniform1i(gl.getUniformLocation(program, "page"), 0);
  gl.uniform1i(gl.getUniformLocation(program, "night"), 1);

  const sampling = (target: number, filter: number): void => {
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
  const n = kit.size;
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, n, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, kit.table);
  sampling(gl.TEXTURE_3D, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  sampling(gl.TEXTURE_2D, gl.NEAREST);
  if (gl.getError() !== gl.NO_ERROR) return null;
  return {
    canvas,
    gl,
    part: gl.getUniformLocation(program, "part"),
    maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
  };
}
