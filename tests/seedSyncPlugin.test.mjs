import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeSeedFile } from '../scripts/seedSyncPlugin.mjs';

describe('seedSyncPlugin writeSeedFile', () => {
  it('validates against glyph-library.schema.json, formats JSON, and rejects invalid payloads', () => {
    const repoRoot = process.cwd();
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'chakobsa-seed-'));

    try {
      fs.mkdirSync(path.join(tmpRoot, 'schema'), { recursive: true });
      fs.mkdirSync(path.join(tmpRoot, 'src/data'), { recursive: true });
      fs.copyFileSync(
        path.join(repoRoot, 'schema/glyph-library.schema.json'),
        path.join(tmpRoot, 'schema/glyph-library.schema.json'),
      );

      const originalSeed = fs.readFileSync(
        path.join(repoRoot, 'src/data/seedLibrary.json'),
        'utf8',
      );
      fs.writeFileSync(path.join(tmpRoot, 'src/data/seedLibrary.json'), originalSeed, 'utf8');

      // Invalid JSON fails 400 without clobbering disk
      const badJson = writeSeedFile('{not-valid-json', tmpRoot);
      expect(badJson.ok).toBe(false);
      expect(badJson.status).toBe(400);
      expect(fs.readFileSync(path.join(tmpRoot, 'src/data/seedLibrary.json'), 'utf8')).toBe(
        originalSeed,
      );

      // Valid JSON but schema violation fails 400 without clobbering disk
      const parsed = JSON.parse(originalSeed);
      parsed.schemaVersion = '9.9.9';
      const badSchema = writeSeedFile(JSON.stringify(parsed), tmpRoot);
      expect(badSchema.ok).toBe(false);
      expect(badSchema.status).toBe(400);
      expect(fs.readFileSync(path.join(tmpRoot, 'src/data/seedLibrary.json'), 'utf8')).toBe(
        originalSeed,
      );

      // Valid update succeeds 200 and writes formatted JSON with trailing newline
      const valid = JSON.parse(originalSeed);
      valid.name = 'Updated Seed Name';
      const saved = writeSeedFile(JSON.stringify(valid), tmpRoot);
      expect(saved.ok).toBe(true);
      expect(saved.status).toBe(200);
      const written = fs.readFileSync(path.join(tmpRoot, 'src/data/seedLibrary.json'), 'utf8');
      expect(written.endsWith('\n')).toBe(true);
      expect(JSON.parse(written).name).toBe('Updated Seed Name');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
