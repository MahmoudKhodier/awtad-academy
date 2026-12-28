export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function check(value: unknown, message = 'Invalid request.'): asserts value {
  if (!value) throw new ApiError(400, 'INVALID', message)
}

export function allow(value: unknown): asserts value {
  if (!value) throw new ApiError(403, 'FORBIDDEN', 'This action is not permitted.')
}

export function authenticated(value: unknown): asserts value {
  if (!value) throw new ApiError(401, 'UNAUTHORIZED', 'Sign in again or check your credentials.')
}

export function retryLater(): never {
  throw new ApiError(429, 'RATE_LIMIT', 'Too many requests. Please try again later.')
}
