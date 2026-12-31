import nextVitals from 'eslint-config-next/core-web-vitals';

const config = [
  { ignores: ['.next/**', 'scratch/**', 'public/**', 'next-env.d.ts'] },
  ...nextVitals,
  {
    rules: {
      // Dialogs here reset themselves in effects, and event handlers use Date.now(). Worth seeing, not worth failing.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
      // Pictures come from addresses creators type in, so they cannot be listed for next/image.
      '@next/next/no-img-element': 'off',
    },
  },
];

export default config;
