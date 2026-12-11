import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const directories = new AsyncLocalStorage<string>();

export function uploadDirectory(...parts: string[]) {
  return path.join(directories.getStore() || (process.env.AWS_LAMBDA_FUNCTION_NAME
    ? path.join(tmpdir(), 'console-api') : path.join(process.cwd(), 'uploads')), ...parts);
}

export async function withTemporaryFiles<T>(work: () => Promise<T>): Promise<T> {
  const directory = mkdtempSync(path.join(tmpdir(), 'console-api-'));
  try { return await directories.run(directory, work); }
  finally { rmSync(directory, { recursive: true, force: true }); }
}
