/// <reference types="vite/client" />
import { enableDevtools } from '@lipi/devtools';

if (import.meta.env.DEV) enableDevtools();

export const app = 'static';
