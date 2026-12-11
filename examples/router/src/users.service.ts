import { Injectable, inject } from '@lipi-js/core';
import type { ResolveFn } from '@lipi-js/router';

export interface User {
  readonly id: string;
  readonly name: string;
  readonly role: string;
}

const USERS: readonly User[] = [
  { id: '1', name: 'Ada Lovelace', role: 'Analyst' },
  { id: '2', name: 'Grace Hopper', role: 'Compiler author' },
  { id: '3', name: 'Alan Turing', role: 'Theorist' },
];

/** Provided by the `users` route only (see app.routes.ts). */
@Injectable()
export class UsersService {
  /** Simulates a network request. */
  list(): Promise<readonly User[]> {
    return new Promise((resolve) =>
      setTimeout(() => {
        resolve(USERS);
      }, 10),
    );
  }

  find(id: string): Promise<User | null> {
    return this.list().then((users) => users.find((u) => u.id === id) ?? null);
  }
}

export const usersResolver: ResolveFn<readonly User[]> = () => inject(UsersService).list();
export const userResolver: ResolveFn<User | null> = (route) =>
  inject(UsersService).find(route.params['id'] ?? '');
