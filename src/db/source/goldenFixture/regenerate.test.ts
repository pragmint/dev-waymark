import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { FIXTURES, writeFixture } from './goldenFixture';
import type { FixtureName } from './goldenFixture';

// Regenerating each fixture reproduces the committed bucket byte for byte, so the generator is
// deterministic and the committed files are what it makes (not edited by hand).

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
}

describe.each(Object.keys(FIXTURES) as FixtureName[])('regenerating the %s fixture', name => {
  const out = mkdtempSync(join(tmpdir(), `waymark-regenerate-${name}-`));

  afterAll(() => {
    rmSync(out, { recursive: true, force: true });
  });

  it(
    'reproduces the committed bucket',
    async () => {
      const summary = await writeFixture(name, out);
      expect(summary.entities).toBeGreaterThan(0);
      const committed = FIXTURES[name].bucket;
      expect(filesUnder(out)).toEqual(filesUnder(committed));
      for (const file of filesUnder(committed)) {
        const same = readFileSync(join(out, file)).equals(readFileSync(join(committed, file)));
        expect({ file, same }).toEqual({ file, same: true });
      }
    },
    { timeout: 120_000 }
  );
});
