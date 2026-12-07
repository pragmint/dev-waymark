import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';

export type LintFinding = { ruleId: string | null; message: string };

const eslint = new ESLint({ cwd: fileURLToPath(new URL('..', import.meta.url)) });

// Lints a code sample as if it lived at `filePath` (relative to the repo root), with the repo's
// real ESLint config, so path-scoped blocks apply and a rule dropped from the config is caught.
export async function lintSample(code: string, filePath: string): Promise<LintFinding[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.map(({ ruleId, message }) => ({ ruleId, message }));
}
