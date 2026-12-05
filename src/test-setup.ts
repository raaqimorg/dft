import { afterAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'dft-tests-'));
process.env['DFT_DATA_DIR'] = dataDir;

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});
