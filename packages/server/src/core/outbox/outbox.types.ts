/** A committed event's delivery identity and encoded payload. */
export interface StoredEvent {
  readonly eventId: string;
  readonly inputVersion: number;
  readonly payload: string;
}

export interface Delivery {
  readonly subscription: string;
  readonly version: number;
}
