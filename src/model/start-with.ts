/**
 * Settings' "Start with": the tool a notebook opens with. PURE.
 *
 * Text is one of them, for typing instead of writing (no Pencil, a
 * keyboard): every notebook then opens ready to type, a tap on a page
 * placing a box.
 */

/** The tools a notebook can open with, in the dropdown's order. */
export const START_TOOLS = ["pen", "highlighter", "eraser", "select", "text"] as const;

/** One of {@link START_TOOLS}. */
export type StartTool = (typeof START_TOOLS)[number];

/** `value` as a tool a notebook can open with, or null when it is none. */
export function startToolOf(value: unknown): StartTool | null {
  return START_TOOLS.find((tool) => tool === value) ?? null;
}

/**
 * The settings that change when "Start with" is set to `tool`. Text also
 * pins the Text tool: unpinned, it hands back the tool used before it once a
 * box is done, and a notebook opened on Text has none, so the pen would be in
 * hand after the first box. The pin stays the user's to take off.
 */
export function startWithSettings(tool: StartTool): {
  defaultTool: StartTool;
  textToolPinned?: true;
} {
  return tool === "text" ? { defaultTool: tool, textToolPinned: true } : { defaultTool: tool };
}
