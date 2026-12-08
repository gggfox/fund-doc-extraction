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
      complexity: ["error", 16],
      "max-params": ["error", 5],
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
    files: ["src/lib/wideEvent.ts", "scripts/**", "tests/**"],
    rules: { "no-console": "off" },
  },
  { files: ["eslint.config.js"], ...tseslint.configs.disableTypeChecked },
);
