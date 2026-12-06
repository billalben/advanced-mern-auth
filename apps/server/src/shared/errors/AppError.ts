/** A problem with one input field; same shape as zod validation errors. */
export interface FieldError {
  /** e.g. `body.password` */
  path: string;
  message: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string | undefined;
  public readonly fields: FieldError[] | undefined;

  constructor(
    statusCode: number,
    message: string,
    code?: string,
    fields?: FieldError[],
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.fields = fields;
    Error.captureStackTrace?.(this, this.constructor);
  }

  static badRequest(message: string, code?: string): AppError {
    return new AppError(400, message, code);
  }

  /**
   * A 400 shaped like a schema validation failure, for rules checked in the
   * service (e.g. a breached password), so clients show it on the field.
   */
  static validation(fields: FieldError[]): AppError {
    return new AppError(400, "Validation failed", "VALIDATION_ERROR", fields);
  }

  static conflict(message: string, code?: string): AppError {
    return new AppError(409, message, code);
  }

  static unauthorized(message = "Unauthorized", code?: string): AppError {
    return new AppError(401, message, code);
  }

  static forbidden(message = "Forbidden", code?: string): AppError {
    return new AppError(403, message, code);
  }

  static notFound(message = "Not found", code?: string): AppError {
    return new AppError(404, message, code);
  }

  static tooManyRequests(
    message = "Too many requests",
    code?: string,
  ): AppError {
    return new AppError(429, message, code);
  }

  static serviceUnavailable(
    message = "Service temporarily unavailable",
    code?: string,
  ): AppError {
    return new AppError(503, message, code);
  }

  static internal(message = "Internal server error", code?: string): AppError {
    return new AppError(500, message, code);
  }
}
