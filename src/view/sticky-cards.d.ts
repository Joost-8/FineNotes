import type GoodObsidianPlugin from "../main";
import type { InkView } from "./ink-view";

export class StickyCards {
  constructor(host: GoodObsidianPlugin);
  settings: { enabled: boolean };
  start(): void;
  createStickyCardAt(view: InkView, index: number, point: { x: number; y: number }): void;
}
export function parseStickyCard(
  raw: string,
): { title: string; blocks: { type: string; text?: string }[] } | null;
export function hasCardMarker(raw: string): boolean;
export function clampCardWidth(value: number): number;
