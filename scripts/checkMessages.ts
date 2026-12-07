import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type CheckMessage = { check: string; message: string };

type Linter = { rules?: Record<string, unknown> };
type CheckModule = { messages?: Record<string, string> };

const DECISION_LINK = /docs\/decisions\/\d{4}-[a-z0-9-]+\.md/g;

export function decisionLinks(message: string): string[] {
  return message.match(DECISION_LINK) ?? [];
}

function findMessageOptions(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(findMessageOptions);
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, inner]) =>
    key === 'message' && typeof inner === 'string' ? [inner] : findMessageOptions(inner)
  );
}

// Messages set in rule options in eslint.config.js, such as no-restricted-imports' `message`.
export function configMessages(config: Linter[]): CheckMessage[] {
  return config.flatMap(block =>
    Object.entries(block.rules ?? {}).flatMap(([rule, setting]) =>
      Array.isArray(setting)
        ? findMessageOptions(setting.slice(1)).map(message => ({ check: rule, message }))
        : []
    )
  );
}

// The fitness scripts are the `scripts/check-*.ts` files that `bun check` runs.
export function fitnessScriptsIn(checkScript: string): string[] {
  return [...checkScript.matchAll(/bun (scripts\/check-[\w-]+\.ts)/g)].map(match => match[1]);
}

function moduleMessages(check: string, module: CheckModule): CheckMessage[] {
  if (!module.messages) throw new Error(`${check} exports no \`messages\` (decision 0001)`);
  return Object.values(module.messages).map(message => ({ check, message }));
}

// Every failure message of every check in the repo, read as data.
export async function collectCheckMessages(root: string): Promise<CheckMessage[]> {
  const ruleFiles = readdirSync(join(root, 'eslint-rules')).filter(file => file.endsWith('.js'));
  const rules = await Promise.all(
    ruleFiles.map(async file => {
      const rule = (await import(join(root, 'eslint-rules', file))).default;
      return moduleMessages(`eslint-rules/${file}`, { messages: rule.meta.messages });
    })
  );

  const config = (await import(join(root, 'eslint.config.js'))).default as Linter[];

  const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const hookFiles = readdirSync(join(root, 'scripts/claude_hooks'))
    .filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .map(file => `scripts/claude_hooks/${file}`);
  const modules = await Promise.all(
    [...fitnessScriptsIn(packageJson.scripts.check), ...hookFiles].map(async file =>
      moduleMessages(file, await import(join(root, file)))
    )
  );

  return [...rules.flat(), ...configMessages(config), ...modules.flat()];
}
