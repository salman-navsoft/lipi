import type { Routes } from '@lipi-js/router';
import { signedIn } from './auth.service.js';
import { AdminPage } from './pages/admin.page.js';
import { HomePage } from './pages/home.page.js';
import { LoginPage } from './pages/login.page.js';
import { NotFoundPage } from './pages/not-found.page.js';
import { UserDetailPage } from './pages/user-detail.page.js';
import { UsersPage } from './pages/users.page.js';
import { userResolver, usersResolver, UsersService } from './users.service.js';

export const routes: Routes = [
  { path: '', component: HomePage, pathMatch: 'full' },
  {
    path: 'users',
    component: UsersPage,
    providers: [UsersService],
    resolve: { users: usersResolver },
    children: [{ path: ':id', component: UserDetailPage, resolve: { user: userResolver } }],
  },
  // Code-split: the about page is a separate chunk, loaded on first visit.
  { path: 'about', loadComponent: () => import('./pages/about.page.js') },
  { path: 'admin', component: AdminPage, canActivate: [signedIn] },
  { path: 'login', component: LoginPage },
  { path: 'people/:id', redirectTo: '/users/:id' },
  { path: '**', component: NotFoundPage },
];
