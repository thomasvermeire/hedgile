/** An input that names something that is not this organisation's (or does not fit): a 400 on `field`. */
export class FieldInputError extends Error {
  constructor(
    readonly field: string,
    message: string
  ) {
    super(message);
    this.name = 'FieldInputError';
  }
}
