// The Node bits a unit test uses (report-pdf.test.ts reads the real font files). Vitest runs in Node; the app's
// tsconfig has no Node types, and this avoids adding @types/node for one call.
declare module "node:fs" {
  export function readFileSync(path: string): Uint8Array;
}

/** The test file's folder (Vitest provides it). */
declare const __dirname: string;
