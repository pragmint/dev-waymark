import { describe, expect, it } from 'bun:test';
import { compareToBaseline } from './baseline';
import {
  findManualInterfaces,
  knownViolations,
  readSchemaFiles,
} from './check-no-manual-interfaces-in-schemas';

describe('findManualInterfaces', () => {
  it('reports an exported interface with its file and line', () => {
    const files = [
      {
        path: 'src/schemas/foo.ts',
        text: "import { z } from 'zod';\nexport interface Foo {\n  id: string;\n}\n",
      },
    ];

    expect(findManualInterfaces(files)).toEqual([
      { file: 'src/schemas/foo.ts', line: 2, text: 'export interface Foo {' },
    ]);
  });

  it('reports an interface that is not exported', () => {
    const files = [{ path: 'src/schemas/foo.ts', text: 'interface Foo {\n  id: string;\n}\n' }];

    expect(findManualInterfaces(files)).toEqual([
      { file: 'src/schemas/foo.ts', line: 1, text: 'interface Foo {' },
    ]);
  });

  it('passes a type derived with z.infer', () => {
    const files = [
      {
        path: 'src/schemas/foo.ts',
        text: "import { z } from 'zod';\nexport const FooSchema = z.object({ id: z.string() });\nexport type Foo = z.infer<typeof FooSchema>;\n",
      },
    ];

    expect(findManualInterfaces(files)).toEqual([]);
  });
});

describe('the schema interface baseline', () => {
  it('lists every manual interface in src/schemas/, and nothing that is fixed', () => {
    const found = findManualInterfaces(readSchemaFiles());

    expect(compareToBaseline(found, knownViolations)).toEqual({ unlisted: [], fixed: [] });
  });
});
