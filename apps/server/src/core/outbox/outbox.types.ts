/** A committed event as stored: its id and its encoded payload. */
export interface StoredEvent {
  readonly eventId: string;
  readonly payload: string;
}

export interface Delivery {
  readonly subscription: string;
  readonly version: number;
}
