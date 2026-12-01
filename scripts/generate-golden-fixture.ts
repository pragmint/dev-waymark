/**
 * Regenerates the golden fixture (fixtures/golden/bucket/) from fixtures/golden/values/: the
 * golden dataset as a pipeline snapshot, with invented raw Jira and GitHub records for its
 * lineage. Run after changing the values or src/db/source/goldenFixture/, and commit the result.
 *
 * Usage: bun scripts/generate-golden-fixture.ts
 */
import {
  writeGoldenFixture,
  GOLDEN_BUCKET_DIR,
} from '../src/db/source/goldenFixture/goldenFixture';

const t0 = performance.now();
const summary = await writeGoldenFixture();
const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
console.log(`Wrote ${GOLDEN_BUCKET_DIR} in ${elapsed}s`);
console.log(`  entities: ${summary.entities}, metadata: ${summary.metadata}`);
for (const [table, rows] of Object.entries(summary.rawRows)) console.log(`  raw.${table}: ${rows}`);
