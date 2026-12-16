import cloudflare from '@cloudflare/oxlint-config'
import { defineConfig } from 'oxlint'

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [...cloudflare.ignorePatterns, '.wrangler/**'],
  // Existing Worker diagnostics are capped by the lint script.
  overrides: [{ files: ['**/*.ts'], rules: {
    curly: 'warn',
    'no-console': 'warn',
    'no-useless-assignment': 'warn',
    'import/consistent-type-specifier-style': 'warn',
    'quality/no-unsafe-dictionary-type': 'warn',
    'quality/no-unknown-returns': 'warn',
    'typescript/array-type': 'warn',
    'typescript/no-unnecessary-type-assertion': 'warn',
    'typescript/no-unsafe-argument': 'warn',
    'typescript/no-unsafe-member-access': 'warn',
    'typescript/no-unsafe-type-assertion': 'warn',
    'unicorn/numeric-separators-style': 'warn',
  } }],
})
