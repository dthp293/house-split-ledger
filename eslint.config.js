const js = require('@eslint/js');
const globals = require('globals');
const html = require('eslint-plugin-html');

// Functions that Apps Script calls by name (doGet) or the page calls through google.script.run.
const SERVER_ENTRY_POINTS = '^(doGet|getData|addItem|addReceipt|deleteItem|saveSettings|settle|markPaid|readReceipt)$';

module.exports = [
  { ignores: ['node_modules/'] },
  js.configs.recommended,
  {
    files: ['src/Code.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        SpreadsheetApp: 'readonly',
        HtmlService: 'readonly',
        LockService: 'readonly',
        PropertiesService: 'readonly',
        console: 'readonly',
        CacheService: 'readonly',
        Session: 'readonly',
        UrlFetchApp: 'readonly',
        Utilities: 'readonly',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: SERVER_ENTRY_POINTS }],
    },
  },
  {
    files: ['src/**/*.html'],
    plugins: { html },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, google: 'readonly' },
    },
  },
  {
    files: ['tests/**/*.js', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: globals.node },
  },
  {
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-implied-eval': 'error',
      'no-new-func': 'off',
    },
  },
];
