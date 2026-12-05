/** Interactive work may use the whole queue; bulk work leaves one place for it. */
export type AiWorkload = 'interactive' | 'bulk';

export interface Waiter {
  readonly start: () => void;
}
