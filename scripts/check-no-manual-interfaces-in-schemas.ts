/**
 * Fitness function: no manual `interface` declarations in src/schemas/
 *
 * All types in src/schemas/ must be derived via z.infer<typeof SomeSchema>.
 * Manual interfaces risk diverging from the Zod schema they're meant to reflect.
 */
import { readFileSync } from 'node:fs';
import { globSync } from 'glob';
import { compareToBaseline, type BaselineEntry, type Violation } from './baseline';

export const messages = {
  manualInterface:
    'Manual interface in src/schemas/. Define a Zod schema and derive the type from it: ' +
    '`export type Foo = z.infer<typeof FooSchema>`. See docs/decisions/0006-derive-schema-types-with-z-infer.md',
  fixedBaselineEntry:
    'Baseline entry no longer violates. Delete it from knownViolations in ' +
    'scripts/check-no-manual-interfaces-in-schemas.ts: the baseline only shrinks. ' +
    'See docs/decisions/0002-no-inline-escapes.md',
};

// Manual interfaces that predate this check. Only ever remove entries (decision 0002).
export const knownViolations: BaselineEntry[] = [];

export type SchemaFile = { path: string; text: string };

export function findManualInterfaces(files: SchemaFile[]): Violation[] {
  return files.flatMap(({ path, text }) =>
    text
      .split('\n')
      .flatMap((line, i) =>
        /^\s*(export\s+)?interface\s+/.test(line)
          ? [{ file: path, line: i + 1, text: line.trim() }]
          : []
      )
  );
}

export function readSchemaFiles(): SchemaFile[] {
  return globSync('src/schemas/*.ts').map(path => ({ path, text: readFileSync(path, 'utf-8') }));
}

if (import.meta.main) {
  const files = readSchemaFiles();
  const { unlisted, fixed } = compareToBaseline(findManualInterfaces(files), knownViolations);

  if (unlisted.length > 0) {
    console.error(`${messages.manualInterface}\n`);
    for (const v of unlisted) console.error(`  ${v.file}:${v.line}  ${v.text}`);
  }
  if (fixed.length > 0) {
    console.error(`${messages.fixedBaselineEntry}\n`);
    for (const entry of fixed) console.error(`  ${entry.file}  ${entry.text}`);
  }
  if (unlisted.length > 0 || fixed.length > 0) process.exit(1);

  console.log(`Checked ${files.length} schema files — no new manual interfaces.`);
}
