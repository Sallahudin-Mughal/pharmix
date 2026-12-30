/** Lowercase, hyphen-separated, 3–32 characters. Used as the public pharmacy code. */
export const SLUG_PATTERN = /^(?=.{3,32}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
}

export function slugFromName(name: string): string {
  const slug = normalizeSlug(name);
  return slug.length >= 3 ? slug : "pharmacy";
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}
