# e2e

End-to-end tests against built example apps. Real-browser _component and
example_ tests already run through Vitest browser mode (`pnpm test:browser`,
`*.browser.spec.ts` next to the code). This directory is for full-app flows
(navigation, SSR + hydration), which arrive with the router (STEP 9) and SSR
(STEP 13).
