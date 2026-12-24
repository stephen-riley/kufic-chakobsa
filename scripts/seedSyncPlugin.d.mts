import type { Plugin } from 'vite';

export const SAVE_SEED_ENDPOINT = '/__api/save-seed';

export function writeSeedFile(
  rawBody: string,
  rootDir: string,
): { ok: true; status: number; path: string } | { ok: false; status: number; error: string };

export function seedSyncPlugin(): Plugin;
