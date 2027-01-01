import js from '@eslint/js';
import globals from 'globals';
export default [
  { ignores: ['dist/**','node_modules/**'] },
  { files: ['**/*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals:globals.node },
    rules: { ...js.configs.recommended.rules, 'no-unused-vars':['error',{argsIgnorePattern:'^_'}], 'no-control-regex':'off' } }
];
