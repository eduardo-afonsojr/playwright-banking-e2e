import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  {
    // Keeps the Page Object Model honest: specs describe behavior, and only
    // the page objects know how to find things on the page.
    files: ["e2e/specs/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.property.name=/^(getBy[A-Z][A-Za-z]*|locator|frameLocator)$/]",
          message:
            "Selectors belong in the page objects (e2e/pages), not in specs.",
        },
      ],
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          name: "@playwright/test",
          message: "Import test and expect from ../fixtures/test instead.",
          allowTypeImports: true,
        },
      ],
    },
  },
  {
    // Playwright fixtures receive a callback called `use`, which the React
    // rules mistake for the hook of the same name.
    files: ["e2e/fixtures/**/*.ts"],
    rules: { "react-hooks/rules-of-hooks": "off" },
  },
  globalIgnores([
    ".next/**",
    "next-env.d.ts",
    "playwright-report/**",
    "blob-report/**",
    "test-results/**",
  ]),
]);
