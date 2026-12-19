import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', 'Modelos 3D/*/**', 'dist/**', 'shared/wasm/**', 'rust/target/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module'
    },
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      eqeqeq: ['error', 'smart'],
      'prefer-const': 'warn'
    }
  },
  {
    files: ['server/**/*.js', 'desktop/**/*.js', 'test/**/*.js', 'tools/**/*.js', 'tools/**/*.mjs', 'eslint.config.js', 'playwright.config.js'],
    languageOptions: { globals: globals.node }
  },
  {
    // Páginas locales de las apps de escritorio (panel del servidor, conexión del cliente): navegador, script clásico
    files: ['server/admin/*.js', 'desktop/client/connect.js'],
    languageOptions: { sourceType: 'script', globals: globals.browser }
  },
  {
    // Preload de Electron (CommonJS, con require)
    files: ['desktop/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node }
  },
  {
    files: ['client/**/*.js', 'Modelos 3D/**/*.js'],
    languageOptions: { globals: { ...globals.browser, io: 'readonly' } }
  },
  {
    // E2E: el código dentro de page.evaluate() corre en el navegador
    files: ['test/e2e/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }
  },
  {
    files: ['shared/**/*.js'],
    languageOptions: { globals: globals['shared-node-browser'] }
  },
  {
    // Math.sin/cos/pow/atan2 dan resultados distintos según el motor y el sistema (V8, Firefox, Safari, Windows, Linux)
    // y en Rust: shared/ usa los de detMath.js, iguales bit a bit en todas partes (docs/MIGRACION_RUST.md, «Fase 1a»)
    files: ['shared/**/*.js'],
    ignores: ['shared/detMath.js'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...['sin', 'cos', 'pow', 'atan2'].map((property) => ({
          object: 'Math',
          property,
          message: `En shared/ usa d${property} de shared/detMath.js: Math.${property} cambia entre motores y sistemas.`
        }))
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "BinaryExpression[operator='**']", message: 'En shared/ usa dpow de shared/detMath.js: ** cambia entre motores y sistemas.' },
        { selector: "AssignmentExpression[operator='**=']", message: 'En shared/ usa dpow de shared/detMath.js: **= cambia entre motores y sistemas.' }
      ]
    }
  }
];
