// The baseline of a check that isn't ESLint (decision 0002): the violations that predate the check,
// matched by file and line text so they survive edits elsewhere in the file. It may only shrink.
export type Violation = { file: string; line: number; text: string };
export type BaselineEntry = { file: string; text: string };

export type BaselineComparison = { unlisted: Violation[]; fixed: BaselineEntry[] };

const keyOf = ({ file, text }: BaselineEntry) => `${file}\n${text}`;

export function compareToBaseline(
  violations: Violation[],
  baseline: BaselineEntry[]
): BaselineComparison {
  const remaining = new Map<string, BaselineEntry[]>();
  for (const entry of baseline) {
    remaining.set(keyOf(entry), [...(remaining.get(keyOf(entry)) ?? []), entry]);
  }

  const unlisted = violations.filter(violation => {
    const listed = remaining.get(keyOf(violation));
    return !listed?.pop();
  });

  return { unlisted, fixed: [...remaining.values()].flat() };
}
