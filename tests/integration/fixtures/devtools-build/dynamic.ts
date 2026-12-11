/// <reference types="vite/client" />
if (import.meta.env.DEV) {
  const { enableDevtools } = await import('@lipi/devtools');
  enableDevtools();
}

export const app = 'dynamic';
