/// <reference types="vite/client" />
import { enableDevtools } from '@lipi-js/devtools';

if (import.meta.env.DEV) enableDevtools();

export const app = 'static';
