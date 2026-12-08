/**
 * The stock valuation methods a valuation run can use. The ending inventory of the Metal Report is valued
 * with the company's method; only WAVG (weighted average, the workbook's) is built: the sheet itself notes
 * that its formula "will need to be updated for other valuation principles (batch, LIFO, FIFO)".
 */
export const SUPPORTED_METHODS = ['WAVG'] as const;
export type SupportedMethod = (typeof SUPPORTED_METHODS)[number];

export const isSupportedMethod = (method: string): method is SupportedMethod =>
  (SUPPORTED_METHODS as readonly string[]).includes(method);
