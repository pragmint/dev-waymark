// The comments ESLint reads as inline config: block comments starting `eslint`, `eslint-disable`,
// `eslint-enable`, `eslint-env`, `global(s)` or `exported`, and the two `eslint-disable-*-line`
// forms, which also work as line comments.
const BLOCK_DIRECTIVE = /^\s*(eslint(-disable|-enable|-env)?|globals?|exported)(\s|$)/;
const LINE_DIRECTIVE = /^\s*eslint-disable(-next)?-line(\s|$)/;
const TS_DIRECTIVE = /^[\s*/]*@ts-(ignore|expect-error|nocheck)\b/;

function isEslintDirective(comment) {
  return (
    LINE_DIRECTIVE.test(comment.value) ||
    (comment.type === 'Block' && BLOCK_DIRECTIVE.test(comment.value))
  );
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow inline ESLint config comments and TypeScript suppression directives',
    },
    schema: [],
    messages: {
      eslintDirective:
        "Inline ESLint config comment. Fix the code the rule points to. A real exception lives in an eslint.config.js override block and in its decision's Exceptions section, and needs the user's agreement. See docs/decisions/0002-no-inline-escapes.md",
      tsDirective:
        "TypeScript suppression comment. Fix the type error instead: narrow the type, add a type guard, parse with Zod, or declare the global's type. See docs/decisions/0002-no-inline-escapes.md",
    },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (isEslintDirective(comment)) {
            context.report({ loc: comment.loc, messageId: 'eslintDirective' });
          } else if (TS_DIRECTIVE.test(comment.value)) {
            context.report({ loc: comment.loc, messageId: 'tsDirective' });
          }
        }
      },
    };
  },
};
