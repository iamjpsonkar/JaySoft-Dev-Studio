// Flat config, dependency-free (no @eslint/js or globals packages). Run: npx eslint@9 .
const g = (names) => Object.fromEntries(names.split(' ').map((n) => [n, 'readonly']));
const browser = g('window document navigator location localStorage sessionStorage history fetch Request Response Headers FormData Blob File URL URLSearchParams AbortController TextEncoder TextDecoder atob btoa crypto performance setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame console prompt confirm alert Worker Event ClipboardEvent DataTransfer DOMParser CustomEvent MutationObserver ResizeObserver IntersectionObserver structuredClone self queueMicrotask getComputedStyle');
const node = g('process Buffer __dirname __filename global');

export default [
  { ignores: ['node_modules/**', 'extension/**'] },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...browser, ...node, chrome: 'readonly' } },
    rules: {
      'no-undef': 'error', 'no-redeclare': 'error', 'no-dupe-keys': 'error', 'no-dupe-args': 'error', 'no-unreachable': 'error',
      'no-const-assign': 'error', 'no-func-assign': 'error', 'no-self-assign': 'error', 'no-unsafe-finally': 'error', 'use-isnan': 'error',
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
      eqeqeq: ['warn', 'smart'],
    },
  },
  { files: ['extension/**/*.js'], languageOptions: { sourceType: 'script', globals: { ...browser, chrome: 'readonly' } }, rules: { 'no-undef': 'error' } },
];
