/// <reference types="vite/client" />
import { enableDevtools } from '@lipijs/devtools';

if (import.meta.env.DEV) enableDevtools();

export const app = 'static';
