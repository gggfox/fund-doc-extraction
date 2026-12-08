import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

const noCrossLayer = (patterns) => ({
  "no-restricted-imports": ["error", { patterns }],
});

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
    files: ["src/**/*.{ts,tsx}", "convex/**/*.ts", "scripts/**"],
    ignores: ["convex/env.ts", "scripts/env.ts"],
    rules: {
      "no-restricted-properties": ["error", { object: "process", property: "env", message: "Read the environment through src/lib/env.ts or convex/env.ts." }],
    },
  },
  {
    files: ["src/lib/wideEvent.ts", "scripts/**", "tests/**"],
    rules: { "no-console": "off" },
  },
  {
    files: ["tests/**"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off", "max-lines-per-function": "off" },
  },
  { files: ["eslint.config.js"], ...tseslint.configs.disableTypeChecked },
);
