/**
 * Recursively strips MongoDB operator keys ($-prefixed or containing '.') from objects
 * to mitigate NoSQL injection payloads.
 */
function stripUnsafeKeys(value) {
  if (Array.isArray(value)) {
    return value.map(stripUnsafeKeys);
  }
  if (value && typeof value === 'object' && value.constructor === Object) {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue;
      }
      clean[key] = stripUnsafeKeys(val);
    }
    return clean;
  }
  return value;
}

export function sanitizeRequest(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = stripUnsafeKeys(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = stripUnsafeKeys(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = stripUnsafeKeys(req.params);
  }
  next();
}
