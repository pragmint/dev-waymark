/**
 * Fitness function: no manual `interface` declarations in src/schemas/
 *
 * All types in src/schemas/ must be derived via z.infer<typeof SomeSchema>.
 * Manual interfaces risk diverging from the Zod schema they're meant to reflect.
 */
import { readFileSync } from 'node:fs';
import { globSync } from 'glob';

export const messages = {
  manualInterface:
    'Manual interface in src/schemas/. Define a Zod schema and derive the type from it: ' +
    '`export type Foo = z.infer<typeof FooSchema>`. See docs/decisions/0006-derive-schema-types-with-z-infer.md',
};

export type SchemaFile = { path: string; text: string };
export type Violation = { file: string; line: number; text: string };

export function findManualInterfaces(files: SchemaFile[]): Violation[] {
  return files.flatMap(({ path, text }) =>
    text
      .split('\n')
      .flatMap((line, i) =>
        /^\s*export\s+interface\s+/.test(line)
          ? [{ file: path, line: i + 1, text: line.trim() }]
          : []
      )
  );
}

if (import.meta.main) {
  const files = globSync('src/schemas/*.ts').map(path => ({
    path,
    text: readFileSync(path, 'utf-8'),
  }));
  const violations = findManualInterfaces(files);

  if (violations.length > 0) {
    console.error(`${messages.manualInterface}\n`);
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line}  ${v.text}`);
    }
    process.exit(1);
  }

  console.log(`Checked ${files.length} schema files — no manual interfaces found.`);
}
