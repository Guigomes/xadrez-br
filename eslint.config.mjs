import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { FlatCompat } from '@eslint/eslintrc';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({ baseDirectory: __dirname });

const eslintConfig = [
  {
    // Artefato gerado pelo Emscripten (build do bbpPairings) — não lintar.
    ignores: ['lib/pairing/wasm/**'],
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-alert': 'error',
    },
  },
  {
    files: ['{app,components}/**/*.{jsx,tsx}'],
    ignores: ['components/ui/modal.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: 'JSXOpeningElement[name.name="dialog"]', message: 'Use Modal de components/ui/modal.' },
        { selector: 'JSXAttribute[name.name="aria-modal"]', message: 'Use Modal de components/ui/modal para diálogos modais.' },
      ],
    },
  },
];

export default eslintConfig;
