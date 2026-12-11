import { Component, computed, inject, signal } from '@lipi-js/core';
import { ActivatedRoute, Router } from '@lipi-js/router';
import { AuthService } from '../auth.service.js';

@Component({
  selector: 'app-login',
  template: `
    <h1>Sign in</h1>
    <label>Name <input #name [value]="defaultName()" /></label>
    <button type="button" (click)="logIn(name.value)">Sign in</button>
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly defaultName = signal('admin');
  /** Where to go after signing in. Router URLs are app paths only, never other sites. */
  readonly next = computed(() => {
    const next = this.route.queryParams()['next'];
    return typeof next === 'string' ? next : '/';
  });

  logIn(name: string): void {
    this.auth.logIn(name.trim() || 'admin');
    void this.router.navigateByUrl(this.next(), { replaceUrl: true });
  }
}
