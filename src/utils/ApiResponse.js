/**
 * Standardized JSON API response envelope.
 */
export class ApiResponse {
  constructor(statusCode, message, data = null, meta = null) {
    this.success = statusCode < 400;
    this.statusCode = statusCode;
    this.message = message;
    this.data = data;
    if (meta !== null) {
      this.meta = meta;
    }
  }
}
