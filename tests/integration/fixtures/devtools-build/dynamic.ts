/// <reference types="vite/client" />
if (import.meta.env.DEV) {
  const { enableDevtools } = await import('@lipi-js/devtools');
  enableDevtools();
}

export const app = 'dynamic';
