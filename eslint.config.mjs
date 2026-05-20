import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-extraneous-class': 'off',
    },
  },
  // React/Next.js frontend — relax rules that conflict with common UI patterns.
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    rules: {
      // Numbers in template literals (e.g. `${score}%`) are idiomatic in UI code.
      '@typescript-eslint/restrict-template-expressions': 'off',
      // Shorthand arrow void returns are ubiquitous in event handlers.
      '@typescript-eslint/no-confusing-void-expression': 'off',
      // Async event handlers (onClick={async () => ...}) are standard in React.
      '@typescript-eslint/no-misused-promises': 'off',
      // Floating promises in fire-and-forget event handlers.
      '@typescript-eslint/no-floating-promises': 'off',
      // Non-null assertions are common when indexing known-length arrays in JSX.
      '@typescript-eslint/no-non-null-assertion': 'off',
      // Dynamic delete is used in form error-state management.
      '@typescript-eslint/no-dynamic-delete': 'off',
      // Single-use type params appear in generic helpers.
      '@typescript-eslint/no-unnecessary-type-parameters': 'off',
      // Unnecessary assertions flagged by inference improvements — noise in UI code.
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      // React 19 deprecated some legacy event types (e.g. FormEvent); ignore until
      // @types/react fully stabilises the new API surface.
      '@typescript-eslint/no-deprecated': 'off',
    },
  },
  {
    ignores: ['**/node_modules/**', '**/.next/**', '**/dist/**', '**/*.config.*'],
  },
)
