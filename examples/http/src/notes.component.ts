import { Component, inject, signal } from '@lipi-js/core';
import { HttpClient, HttpErrorResponse, httpResource } from '@lipi-js/http';

export interface Note {
  readonly id: number;
  readonly text: string;
}

function describe(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return (error.error as { name?: string } | null)?.name === 'TimeoutError'
        ? 'The server took too long to answer.'
        : 'Network error.';
    }
    const message = (error.error as { message?: string } | null)?.message;
    return `${String(error.status)}: ${message ?? error.statusText}`;
  }
  return String(error);
}

@Component({
  selector: 'app-notes',
  templateUrl: './notes.component.html',
})
export class NotesComponent {
  private readonly http = inject(HttpClient);
  readonly query = signal('');
  /** Reloads whenever `query` changes; outdated requests are aborted. */
  readonly notes = httpResource<Note[]>(() => ({
    url: '/api/notes',
    params: { q: this.query() },
  }));
  readonly draft = signal('');
  readonly saving = signal(false);
  readonly message = signal<string | null>(null);

  submit(event: Event): void {
    event.preventDefault();
    void this.add();
  }

  async add(): Promise<void> {
    this.saving.set(true);
    this.message.set(null);
    try {
      const note = await this.http.post<Note>('/api/notes', { text: this.draft() });
      this.draft.set('');
      this.message.set(`Added #${String(note.id)}.`);
      this.notes.reload();
    } catch (error) {
      this.message.set(describe(error));
    } finally {
      this.saving.set(false);
    }
  }

  async remove(note: Note): Promise<void> {
    try {
      await this.http.delete(`/api/notes/${String(note.id)}`);
      this.notes.reload();
    } catch (error) {
      this.message.set(describe(error));
    }
  }

  async slow(): Promise<void> {
    this.message.set(null);
    try {
      await this.http.get('/api/slow', { params: { ms: 2000 }, timeout: 300 });
      this.message.set('Slow request finished.');
    } catch (error) {
      this.message.set(describe(error));
    }
  }

  async fail(): Promise<void> {
    try {
      await this.http.get('/api/fail');
    } catch (error) {
      this.message.set(describe(error));
    }
  }

  readonly describe = describe;
}
