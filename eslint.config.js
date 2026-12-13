import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

const UNSCOPED_CONVEX_FILES = ["convex/users.ts", "convex/tenants.ts", "convex/migrations.ts", "convex/workflow.ts"];

const noCrossLayer = (patterns) => ({
  "no-restricted-imports": ["error", { patterns }],
});

const LITERAL_TEXT = /[A-Za-z\u00C0-\u024F]/.source;

const LITERAL_UI_TEXT = [
  { selector: `JSXText[value=/${LITERAL_TEXT}/]`, message: "Do not write UI text in JSX. Add a key to the catalogs and read it from COPY in src/ui/copy.ts." },
  { selector: `JSXElement > JSXExpressionContainer > :matches(Literal[value=/${LITERAL_TEXT}/], TemplateLiteral[expressions.length=0])`, message: "Do not write UI text in JSX. Add a key to the catalogs and read it from COPY in src/ui/copy.ts." },
  {
    selector: `JSXAttribute[name.name=/^(aria-label|aria-description|title|alt|placeholder)$/] > Literal[value=/${LITERAL_TEXT}/]`,
    message: "Do not write UI text in an attribute. Add a key to the catalogs and read it from COPY in src/ui/copy.ts.",
  },
];

const HARD_CODED_TEXT_ALLOW_LIST = ["src/ui/DocumentsPage.tsx", "src/ui/RunHistory.tsx", "src/ui/evals/EvalsPage.tsx"];

export default tseslint.config(
  { ignores: ["dist", "coverage", "convex/_generated", "node_modules", "src/routeTree.gen.ts", ".output"] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { projectService: { allowDefaultProject: ["eslint.config.js"] }, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "@typescript-eslint/no-unnecessary-condition": "error",
      "@typescript-eslint/prefer-nullish-coalescing": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      complexity: ["error", 15],
      "max-params": ["error", 4],
      "max-lines-per-function": ["error", { max: 80, skipBlankLines: true, skipComments: true }],
      "no-nested-ternary": "error",
      "no-console": "error",
    },
  },
  {
    files: ["src/lib/**/*.ts"],
    rules: noCrossLayer([
      { group: ["**/convex/**", "**/ui/**", "react", "react-dom", "convex/*"], message: "src/lib is the pure core. Do not import Convex, React or the UI." },
    ]),
  },
  {
    files: ["src/ui/**/*.{ts,tsx}", "src/routes/**/*.{ts,tsx}", "src/router.tsx"],
    rules: noCrossLayer([
      { group: ["**/lib/llm", "**/lib/stages/*", "**/lib/wideEvent", "**/lib/env"], message: "The UI must not import server-side modules." },
    ]),
  },
  {
    files: ["convex/**/*.ts"],
    ignores: ["convex/lib/guard.ts", ...UNSCOPED_CONVEX_FILES],
    rules: noCrossLayer([
      {
        group: ["**/_generated/server"],
        importNames: ["query", "mutation", "action", "internalQuery", "internalMutation"],
        message: "Build functions with the guard builders in convex/lib/guard.ts. Internal functions use tenantInternalQuery or tenantInternalMutation.",
      },
    ]),
  },
  {
    files: UNSCOPED_CONVEX_FILES,
    rules: noCrossLayer([
      {
        group: ["**/_generated/server"],
        importNames: ["query", "mutation", "action"],
        message: "Build public functions with the guard builders in convex/lib/guard.ts.",
      },
    ]),
  },
  {
    files: ["src/**/*.{ts,tsx}", "convex/**/*.ts", "scripts/**", "e2e/**", "playwright.config.ts"],
    ignores: ["convex/env.ts", "scripts/env.ts", "e2e/env.ts"],
    rules: {
      "no-restricted-properties": ["error", { object: "process", property: "env", message: "Read the environment through src/lib/env.ts or convex/env.ts." }],
    },
  },
  {
    files: ["e2e/**/*.spec.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name=/^(getByText|getByLabel|getByPlaceholder|getByAltText|getByTitle)$/] > :matches(Literal, TemplateLiteral[expressions.length=0]).arguments:first-child",
          message: "Do not write screen text in a spec. Read it from COPY in src/ui/copy.ts.",
        },
        {
          selector: "CallExpression[callee.property.name='getByRole'] > ObjectExpression > Property[key.name='name'] > :matches(Literal, TemplateLiteral[expressions.length=0])",
          message: "Do not write screen text in a spec. Read it from COPY in src/ui/copy.ts.",
        },
        {
          selector: "CallExpression[callee.property.name=/^(toHaveText|toContainText|toHaveAccessibleName)$/] > :matches(Literal, TemplateLiteral[expressions.length=0]).arguments:first-child",
          message: "Do not write screen text in a spec. Read it from COPY in src/ui/copy.ts.",
        },
      ],
    },
  },
  {
    files: ["e2e/**/*.spec.ts"],
    ignores: ["e2e/signIn.spec.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { paths: [{ name: "@playwright/test", importNames: ["test"], message: "Import test from e2e/auth.ts. Its fixture signs in the test user." }] },
      ],
    },
  },
  {
    files: ["src/ui/**/*.tsx", "src/routes/**/*.tsx"],
    ignores: HARD_CODED_TEXT_ALLOW_LIST,
    rules: { "no-restricted-syntax": ["error", ...LITERAL_UI_TEXT] },
  },
  {
    files: ["src/lib/wideEvent.ts", "scripts/**", "tests/**", "e2e/stub/main.ts"],
    rules: { "no-console": "off" },
  },
  {
    files: ["tests/**"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off", "max-lines-per-function": "off" },
  },
  { files: ["eslint.config.js"], ...tseslint.configs.disableTypeChecked },
);
