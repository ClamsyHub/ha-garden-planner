import type { PlannerApi } from "./api";

// CRC-32 verifies the exact complete file independently of the transport. The
// server also retains SHA-256 for the staged import and reviewed preview token.
const crcTable = Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++)
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});
export function importChecksum(bytes: Uint8Array, previous = 0): number {
  let crc = previous ^ 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]!;
  return (crc ^ 0xffffffff) >>> 0;
}
export function newImportRequest(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
export function retryableImportError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return (
    error instanceof TypeError ||
    (error instanceof DOMException &&
      ["TimeoutError", "NetworkError", "AbortError"].includes(error.name)) ||
    [
      "not_loaded",
      "import_transport",
      "connection_lost",
      "connection_failed",
    ].includes(code ?? "")
  );
}
export async function importPause(
  ms: number,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) throw new DOMException("Import cancelled", "AbortError");
  await new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException("Import cancelled", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}
export async function retryImport<T>(
  api: PlannerApi,
  operation: string,
  parameters: Record<string, unknown>,
  signal: AbortSignal,
  reconnecting: (attempt: number) => void,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted)
      throw new DOMException("Import cancelled", "AbortError");
    try {
      const value = await api.command<T>(operation, parameters);
      reconnecting(0);
      return value;
    } catch (error) {
      if (signal.aborted || !retryableImportError(error) || attempt >= 5)
        throw error;
      reconnecting(attempt + 1);
      await importPause(Math.min(1000 * 2 ** attempt, 15000), signal);
    }
  }
}
