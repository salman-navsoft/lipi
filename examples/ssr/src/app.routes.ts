import type { Routes } from '@lipi-js/router';
import { HomePage } from './pages/home.page.js';
import { NotFoundPage } from './pages/not-found.page.js';
import { UserPage } from './pages/user.page.js';
import { UsersPage } from './pages/users.page.js';

export const routes: Routes = [
  { path: '', component: HomePage, pathMatch: 'full' },
  { path: 'users', component: UsersPage },
  { path: 'users/:id', component: UserPage },
  { path: 'people/:id', redirectTo: '/users/:id' },
  { path: '**', component: NotFoundPage },
];
