# beatrep

A minimal React Native (Expo) app for musicians to practice rhythm patterns.
One page, dark UI, no distractions.

## Stack

- Expo (managed, TypeScript)
- React Native

## Develop

```sh
npm install
npx expo start
```

Then open on a device via the Expo Go app or a dev client.

## Build

iOS bundle: `com.ayoubsbai.beatrep`
Android package: `com.ayoubsbai.beatrep`

## Test

```sh
npm run typecheck
npm test            # unit tests (node:test, no extra deps)
```

End-to-end smoke test in headless Chrome (see header of `scripts/e2e-web.mjs`):

```sh
npm install --no-save react-dom@19.1.0 react-native-web@~0.21.0 @expo/metro-runtime@~6.1.2
npx expo export -p web --output-dir dist
node scripts/e2e-web.mjs dist
```

See `LOG.md` for the work log, known issues and next steps.
