/**
 * Builds strict CORS options from comma-separated CORS_ORIGINS env var.
 */
export function buildCorsOptions(corsOrigins = 'http://localhost:3000') {
  const allowlist = corsOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    origin(origin, callback) {
      // Allow non-browser clients (e.g. curl, health checks) with no Origin header
      if (!origin || allowlist.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS policy`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
}
