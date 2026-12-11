import { Injectable, inject, signal } from '@lipi-js/core';
import { Router, type CanActivateFn } from '@lipi-js/router';

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly user = signal<string | null>(null);

  logIn(name: string): void {
    this.user.set(name);
  }

  logOut(): void {
    this.user.set(null);
  }
}

/** Lets signed-in users through; sends others to /login?next=<url>. */
export const signedIn: CanActivateFn = (_route, state) =>
  inject(AuthService).user() !== null ||
  inject(Router).createUrlTree(['/login'], { queryParams: { next: state.url } });
