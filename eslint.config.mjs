import js from "@eslint/js";
import globals from "globals";
import prettier from "eslint-plugin-prettier";
import prettierConfig from "eslint-config-prettier";

const baseRules = {
  ...js.configs.recommended.rules,
  ...prettierConfig.rules,
  "prettier/prettier": "error",
};

export default [
  {
    files: ["**/*.{js,mjs,cjs}"],
    ignores: ["coverage/**", "node_modules/**"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...globals.node,
      },
    },
    plugins: {
      prettier,
    },
    rules: baseRules,
  },
  {
    files: ["tests/**/*.{js,mjs,cjs}", "**/*.test.{js,mjs,cjs}"],
    languageOptions: {
      globals: {
        ...globals.jest,
      },
    },
  },
];
