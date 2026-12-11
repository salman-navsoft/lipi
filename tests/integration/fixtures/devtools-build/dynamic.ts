/// <reference types="vite/client" />
if (import.meta.env.DEV) {
  const { enableDevtools } = await import('@lipijs/devtools');
  enableDevtools();
}

export const app = 'dynamic';
