/**
 * Regenerates the committed fixtures: pipeline snapshots with invented raw Jira and GitHub records
 * for their lineage.
 *   fixtures/golden/bucket/  from fixtures/golden/values/, the golden dataset `bun dev` reads
 *   fixtures/e2e/bucket/     from src/db/source/goldenFixture/e2eValues.ts, for `bun test:e2e`
 * Run after changing either's values or src/db/source/goldenFixture/, and commit the result.
 *
 * Usage: bun scripts/generate-golden-fixture.ts
 */
import { FIXTURES, writeFixture } from '../src/db/source/goldenFixture/goldenFixture';
import type { FixtureName } from '../src/db/source/goldenFixture/goldenFixture';

for (const name of Object.keys(FIXTURES) as FixtureName[]) {
  const t0 = performance.now();
  const summary = await writeFixture(name);
  const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(`Wrote ${FIXTURES[name].bucket} in ${elapsed}s`);
  console.log(`  entities: ${summary.entities}, metadata: ${summary.metadata}`);
  for (const [table, rows] of Object.entries(summary.rawRows))
    console.log(`  raw.${table}: ${rows}`);
}
