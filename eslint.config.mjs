import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      'demo-extractor/**/*',
      'graphify-out/**/*',
    ],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
