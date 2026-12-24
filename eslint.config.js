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
    files: ['server/**/*.js', 'desktop/**/*.js', 'test/**/*.js', 'test/**/*.mjs', 'tools/**/*.js', 'tools/**/*.mjs', 'eslint.config.js', 'playwright.config.js'],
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
    // Math.sin/cos/tan/pow/exp/atan2/atan/asin/acos dan resultados distintos según el motor y el sistema (V8, Firefox,
    // Safari, Chrome y Node, Windows, Linux) y en Rust: shared/ usa los de detMath.js, iguales bit a bit en todas partes
    // (docs/MIGRACION_RUST.md, «Fase 1a»). Las demás trascendentes no tienen versión determinista todavía.
    // server/ también: una partida grabada en Node tiene que repetirse igual en Rust («Fase 2c»).
    files: ['shared/**/*.js', 'server/gameRoom.js', 'server/room/**/*.js', 'server/nav/**/*.js'],
    ignores: ['shared/detMath.js'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...['sin', 'cos', 'tan', 'pow', 'exp', 'atan2', 'atan', 'asin', 'acos'].map((property) => ({
          object: 'Math',
          property,
          message: `En shared/ y server/ usa d${property} de shared/detMath.js: Math.${property} cambia entre motores y sistemas.`
        })),
        ...['log', 'log2', 'log10', 'log1p', 'expm1', 'sinh', 'cosh', 'tanh', 'cbrt', 'asinh', 'acosh', 'atanh'].map((property) => ({
          object: 'Math',
          property,
          message: `Math.${property} cambia entre motores y sistemas y no tiene versión determinista: agrégala a shared/detMath.js si la necesitas.`
        }))
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "BinaryExpression[operator='**']", message: 'En shared/ y server/ usa dpow de shared/detMath.js: ** cambia entre motores y sistemas.' },
        { selector: "AssignmentExpression[operator='**=']", message: 'En shared/ y server/ usa dpow de shared/detMath.js: **= cambia entre motores y sistemas.' }
      ]
    }
  }
];
