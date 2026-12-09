// The only way functions reach thumb-image.ts (ImageScript): loaded on first use, inside try/catch and a time
// limit, like logo-safe.ts. Nothing in this file throws: any failure → null (the card shows its placeholder).

type ThumbTools = typeof import("./thumb-image.ts");

let loading: Promise<ThumbTools | null> | null = null;

function loadThumbTools(): Promise<ThumbTools | null> {
  loading ??= Promise.race([
    import("./thumb-image.ts").catch((e) => {
      console.error(`thumb tools unavailable: ${(e as Error)?.message ?? e}`);
      return null;
    }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 8_000)),
  ]).then((tools) => {
    if (!tools) loading = null;
    return tools;
  });
  return loading;
}

/** A small JPEG of the image, or null. */
export async function shrinkSafely(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const tools = await loadThumbTools();
    return tools ? await tools.shrinkToJpeg(bytes) : null;
  } catch (e) {
    console.error(`thumbnail not shrunk: ${(e as Error)?.message ?? e}`);
    return null;
  }
}
