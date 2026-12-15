/** Rules for reply generation snapshots. */
export class ReplyValidation {
  private constructor() {}

  /**
   * Only conversions carry a conversion, and only answers name the question version they answer.
   */
  static generationOrigin(generation: {
    origin: string;
    conversion?: unknown;
    questionVersionId?: unknown;
  }): boolean {
    return (
      (generation.origin === 'convert') === (generation.conversion !== undefined) &&
      (generation.questionVersionId === undefined || generation.origin === 'answer')
    );
  }

  /** A conversion's base version is a user version of the replied message within the snapshot. */
  static conversionBaseInSnapshot(snapshot: {
    messageId: unknown;
    generation?: { conversion?: { baseVersionId: unknown } | undefined } | undefined;
    messages: readonly { messageId: unknown; versionId: unknown; role: string }[];
  }): boolean {
    const conversion = snapshot.generation?.conversion;

    return (
      !conversion ||
      snapshot.messages.some(
        (message) =>
          message.messageId === snapshot.messageId &&
          message.versionId === conversion.baseVersionId &&
          message.role === 'user'
      )
    );
  }
}
