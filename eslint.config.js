// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      // Adapted from js-framework-benchmark; built by each framework's own toolchain.
      'benchmarks/frameworks/apps/{angular,react,vue,svelte,solid}/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.check.json', './editors/vscode/tsconfig.check.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      // Decorated classes (e.g. `@Component({...}) class Foo {}`) are meaningful even when empty.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Deep imports bypass the package `exports` boundary (ADR-010). The
      // `internal` subpaths are reserved for other LIPI packages.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              // Public subpaths: /internal (framework packages) and /testing.
              group: ['@lipi-js/*/*', '!@lipi-js/*/internal', '!@lipi-js/*/testing'],
              message: 'Import @lipi-js packages only through their public entry.',
            },
          ],
        },
      ],
    },
  },
  {
    // Tests use plain undecorated classes as fixtures (e.g. "not a component").
    files: ['**/*.spec.ts'],
    rules: { '@typescript-eslint/no-extraneous-class': 'off' },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    // Example production servers run on Node.
    files: ['examples/*/server.mjs'],
    languageOptions: {
      globals: { process: 'readonly', console: 'readonly', URL: 'readonly' },
    },
  },
);
