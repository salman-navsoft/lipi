export interface Todo {
  readonly id: number;
  readonly title: string;
  readonly done: boolean;
}

export type Filter = 'all' | 'active' | 'done';
