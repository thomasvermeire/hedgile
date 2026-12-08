/** The kinds of object a PDF can be attached to (browser-safe). */
export const documentObjectTypes = ['contract', 'delivery', 'analysis', 'invoice'] as const;
export type DocumentObjectType = (typeof documentObjectTypes)[number];

export interface DocumentInfo {
  id: string;
  objectType: DocumentObjectType;
  objectId: string;
  filename: string;
  contentType: string;
  size: number;
}
