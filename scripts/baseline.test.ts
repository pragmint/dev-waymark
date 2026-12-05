import { describe, expect, it } from 'bun:test';
import { compareToBaseline } from './baseline';

const foo = { file: 'src/schemas/foo.ts', line: 2, text: 'export interface Foo {' };
const bar = { file: 'src/schemas/bar.ts', line: 7, text: 'export interface Bar {' };

describe('compareToBaseline', () => {
  it('lets a listed violation through, wherever its line has moved to', () => {
    expect(compareToBaseline([foo], [{ file: foo.file, text: foo.text }])).toEqual({
      unlisted: [],
      fixed: [],
    });
  });

  it('reports a violation the baseline does not list', () => {
    expect(compareToBaseline([foo, bar], [{ file: foo.file, text: foo.text }])).toEqual({
      unlisted: [bar],
      fixed: [],
    });
  });

  it('reports a listed entry that no longer violates, so the baseline only shrinks', () => {
    const gone = { file: bar.file, text: bar.text };

    expect(compareToBaseline([], [gone])).toEqual({ unlisted: [], fixed: [gone] });
  });

  it('counts duplicates: a second copy of a listed line is new', () => {
    const copy = { ...foo, line: 9 };

    expect(compareToBaseline([foo, copy], [{ file: foo.file, text: foo.text }])).toEqual({
      unlisted: [copy],
      fixed: [],
    });
  });
});
