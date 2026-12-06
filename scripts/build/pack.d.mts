export function packText(text: string): string;
export const CHANGELOG_RELEASES: number;
export function releasedPart(markdown: string, keep?: number): string;
export const DATA_MODULES: string[];
export function packedTextModule(text: string): string;
export function assertJsonExact(value: unknown, where?: string): void;
export function packedDataModule(source: string, file?: string): Promise<string>;
export function packPlugin(root: string): unknown;
export function packedWorkerModule(
  entry: string,
  options: { minify: boolean; stringless: boolean },
): Promise<{ contents: string; inputs: string[]; bytes: number }>;
export const STRINGLESS_WORKERS: string[];
export const STRINGLESS_TABLE: string;
