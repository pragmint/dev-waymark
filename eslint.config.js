import { execSync } from 'node:child_process';
import js from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import prettierConfig from 'eslint-config-prettier';
import prettierPlugin from 'eslint-plugin-prettier';
import cyclomaticPlugin from 'eslint-plugin-cyclomatic-complexity';
import noNestedTry from './eslint-rules/no-nested-try.js';
import noInlineEnoentCheck from './eslint-rules/no-inline-enoent-check.js';
import noInlineEscapeComments from './eslint-rules/no-inline-escape-comments.js';
import { listOtherWorktreePaths } from './src/domain/worktreeIgnores.ts';

// Other git worktrees are sometimes created as subdirectories of this repo
// (e.g. `git worktree add my-feature`), which puts them inside ESLint's `**`
// globs. Ignore any such worktree directory automatically instead of hardcoding names.
function getOtherWorktreeIgnores() {
  try {
    const output = execSync('git worktree list --porcelain', { encoding: 'utf8' });
    return listOtherWorktreePaths(output, process.cwd()).map(rel => `${rel}/**`);
  } catch {
    return [];
  }
}

const TYPED_ALTERNATIVES =
  "Narrow the type, add a type guard, parse with Zod, or declare the global's type. See docs/decisions/0002-no-inline-escapes.md";

export default [
  js.configs.recommended,
  {
    // Decision 0002: no inline escapes. Exceptions live in override blocks in this file.
    linterOptions: { noInlineConfig: true },
  },
  {
    files: ['eslint.config.js'],
    languageOptions: {
      globals: {
        process: 'readonly',
      },
    },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 2024,
        sourceType: 'module',
      },
      globals: {
        Bun: 'readonly',
        console: 'readonly',
        process: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        module: 'readonly',
        require: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
      prettier: prettierPlugin,
      'cyclomatic-complexity': cyclomaticPlugin,
      local: {
        rules: {
          'no-nested-try': noNestedTry,
          'no-inline-enoent-check': noInlineEnoentCheck,
          'no-inline-escape-comments': noInlineEscapeComments,
        },
      },
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      ...prettierConfig.rules,
      'prettier/prettier': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // no-explicit-any and ban-ts-comment can't take a custom message, so decision 0002's
      // no-restricted-syntax selectors and local/no-inline-escape-comments replace them.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/ban-ts-comment': 'off',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'TSAsExpression > TSAsExpression.expression > TSUnknownKeyword.typeAnnotation',
          message: `Double cast through unknown. ${TYPED_ALTERNATIVES}`,
        },
        {
          selector: 'TSAsExpression > TSAnyKeyword',
          message: `Cast to any. ${TYPED_ALTERNATIVES}`,
        },
        {
          selector: ':not(TSAsExpression) > TSAnyKeyword',
          message: `\`any\` turns off type checking. Use a precise type or \`unknown\`. ${TYPED_ALTERNATIVES}`,
        },
      ],
      'no-undef': 'off',
      'cyclomatic-complexity/zee-codeBlockComplexity': 'error',
      'local/no-nested-try': 'error',
      'local/no-inline-enoent-check': 'error',
      'local/no-inline-escape-comments': 'error',
    },
  },
  {
    files: ['src/frontend/**/*.ts', 'src/frontend/**/*.tsx'],
    rules: {
      'no-console': 'error',
    },
  },
  {
    // This is the canonical implementation of the ENOENT check the rule
    // otherwise forbids inline.
    files: ['src/loaders/isEnoentError.ts'],
    rules: {
      'local/no-inline-enoent-check': 'off',
    },
  },
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    ignores: ['src/frontend/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['*/frontend/scripts/*'],
              message:
                'Server code must not import frontend scripts. Move shared types to src/schemas/ and shared logic to src/domain/, and import them from there. See docs/decisions/0005-server-code-never-imports-frontend-scripts.md',
            },
          ],
        },
      ],
    },
  },
  {
    ignores: [
      'node_modules',
      'dist',
      'build',
      'public',
      'eslint-rules',
      'pipeline/.venv',
      // devenv's state, including the pipeline's venv when synced from `devenv shell`.
      '.devenv',
      // Generated fixture data (scripts/generate-golden-fixture.ts).
      'fixtures',
      ...getOtherWorktreeIgnores(),
    ],
  },
];
