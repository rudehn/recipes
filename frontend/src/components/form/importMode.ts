/** Which way a recipe is imported: from a page's link, or from pasted text. */
export type ImportMode = "link" | "text";

/** The import the Add recipe menu asked for, if it asked: `?import=link` or `?import=text`. */
export function askedImport(search: string): ImportMode | null {
  const asked = new URLSearchParams(search).get("import");
  return asked === "link" || asked === "text" ? asked : null;
}
