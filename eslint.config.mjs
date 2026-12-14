import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * Golden rule 10 (see plan): `$queryRawUnsafe` / `$executeRawUnsafe` bypass the
 * tenant extension. They are banned everywhere. Use parameterised $queryRaw /
 * $executeRaw, or a typed Prisma query.
 */
const forbiddenRawCalls =
  "CallExpression[callee.property.name=/^\\$(queryRawUnsafe|executeRawUnsafe)$/]";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/.next-dev/**",
      "**/coverage/**",
      "**/.turbo/**",
      "**/prisma/migrations/**",
      "**/next-env.d.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: forbiddenRawCalls,
          message:
            "$queryRawUnsafe / $executeRawUnsafe bypass tenant isolation. Use parameterised $queryRaw / $executeRaw.",
        },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "no-console": "off",
    },
  },
);
