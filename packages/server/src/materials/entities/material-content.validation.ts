/** Rules for authored quiz and flashcard bodies. */
export class MaterialContentValidation {
  private constructor() {}

  /** Ordering items each carry a distinct text. */
  static distinctOrderingItems(items: readonly { text: string }[]): boolean {
    return MaterialContentValidation.distinctBy(items, (item) => item.text);
  }

  /** Matching terms and definitions are each distinct after Unicode and case normalization. */
  static distinctMatchingPairs({
    pairs
  }: {
    pairs: readonly { term: string; definition: string }[];
  }): boolean {
    return (
      MaterialContentValidation.distinctBy(pairs, (pair) =>
        MaterialContentValidation.normalizeMatchingText(pair.term)
      ) &&
      MaterialContentValidation.distinctBy(pairs, (pair) =>
        MaterialContentValidation.normalizeMatchingText(pair.definition)
      )
    );
  }

  /** A single-choice question marks exactly one choice correct. */
  static singleCorrectChoice(question: { choices: readonly { isCorrect: boolean }[] }): boolean {
    return question.choices.filter((choice) => choice.isCorrect).length === 1;
  }

  /** A multiple-choice question marks at least one choice correct. */
  static someCorrectChoice(question: { choices: readonly { isCorrect: boolean }[] }): boolean {
    return question.choices.some((choice) => choice.isCorrect);
  }

  /** A fill-in-the-blank prompt contains exactly one blank, written as four underscores. */
  static singleBlank(prompt: string): boolean {
    const blanks = prompt.match(/_{4,}/g);

    return blanks?.length === 1 && blanks[0] === '____';
  }

  /** Flashcards that keep an identity never share it with another card. */
  static uniqueCardIds(content: { cards: readonly { cardId?: bigint | undefined }[] }): boolean {
    const ids = content.cards.flatMap((card) => (card.cardId === undefined ? [] : [card.cardId]));

    return new Set(ids).size === ids.length;
  }

  private static normalizeMatchingText(value: string): string {
    return value.trim().normalize('NFKC').toLowerCase();
  }

  private static distinctBy<T>(values: readonly T[], key: (value: T) => unknown): boolean {
    return new Set(values.map(key)).size === values.length;
  }
}
