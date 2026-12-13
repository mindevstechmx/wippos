import tseslint from 'typescript-eslint';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import js from '@eslint/js';

export default tseslint.config(
    {
        ignores: [
            'node_modules/',
            'dist/',
            'dist-electron/',
            'dist-scripts/',
            'release/',
            '.tmp/',
            '.logs/',
            'admin-data/',
            'build/',
            'electron/main.js',
            'add-100-shoes.js',
            'generate_sql.js',
            'docker-compose*.yml',
            'Dockerfile*',
        ],
    },

    js.configs.recommended,

    // TypeScript rules — scoped to .ts/.tsx only
    ...tseslint.configs.recommended.map((c) => ({ ...c, files: ['**/*.{ts,tsx}'] })),

    // ── Global rule overrides ──
    {
        rules: {
            '@typescript-eslint/no-explicit-any': 'off',
        },
    },

    // ── React + TS frontend settings ──
    {
        files: ['src/**/*.{ts,tsx}', 'electron/**/*.ts'],
        plugins: {
            react,
            'react-hooks': reactHooks,
        },
        languageOptions: {
            globals: {
                ...globals.browser,
                ...globals.node,
            },
        },
        settings: {
            react: { version: '18' },
        },
        rules: {
            ...react.configs.recommended.rules,
            ...reactHooks.configs.recommended.rules,
            'react/react-in-jsx-scope': 'off',
            'react/prop-types': 'off',
            'no-unused-vars': 'off',
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
            'react-hooks/set-state-in-effect': 'off',
            'react-hooks/exhaustive-deps': 'off',
        },
    },

    // ── Environment overrides ──
    {
        files: ['server/**/*.mjs', 'scripts/**/*.mjs'],
        languageOptions: { globals: globals.node },
        rules: { 'no-console': 'off' },
    },
    {
        files: ['admin-web/**/*.js'],
        languageOptions: { globals: globals.browser },
        rules: { 'no-console': 'off', 'no-unused-vars': 'warn' },
    },
    {
        files: ['**/*.cjs'],
        languageOptions: {
            globals: { ...globals.node, exports: true, module: true },
            sourceType: 'commonjs',
        },
        rules: { 'no-console': 'off' },
    },
);
