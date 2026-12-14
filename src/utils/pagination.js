/**
 * Normalizes pagination query parameters with safe upper bounds.
 */
export function parsePagination(query = {}, defaults = { page: 1, limit: 10, maxLimit: 50 }) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || defaults.page);
  const rawLimit = Number.parseInt(query.limit, 10) || defaults.limit;
  const limit = Math.min(defaults.maxLimit, Math.max(1, rawLimit));
  const skip = (page - 1) * limit;

  return { page, limit, skip };
}
