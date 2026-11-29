/**
 * Typed view of the axios instance @medusajs/test-utils hands to suites
 * (it is typed as any there).
 */
export interface HttpResponse<T> {
  status: number
  data: T
  headers: Record<string, string | string[] | undefined>
}

export interface RequestConfig {
  headers?: Record<string, string>
  responseType?: "json" | "text" | "arraybuffer"
  /** A body for DELETE, which axios takes here. */
  data?: unknown
  /** Milliseconds before axios gives up (a request the server never answers). */
  timeout?: number
}

export interface HttpClient {
  get<T = unknown>(url: string, config?: RequestConfig): Promise<HttpResponse<T>>
  post<T = unknown>(url: string, body?: unknown, config?: RequestConfig): Promise<HttpResponse<T>>
  put<T = unknown>(url: string, body?: unknown, config?: RequestConfig): Promise<HttpResponse<T>>
  delete<T = unknown>(url: string, config?: RequestConfig): Promise<HttpResponse<T>>
  head<T = unknown>(url: string, config?: RequestConfig): Promise<HttpResponse<T>>
  options<T = unknown>(url: string, config?: RequestConfig): Promise<HttpResponse<T>>
  /** Any method, chosen at run time (a sweep over routes). */
  request<T = unknown>(
    config: RequestConfig & { url: string; method: string }
  ): Promise<HttpResponse<T>>
}

/** Resolves with the response for 4xx/5xx too, so tests can assert on it. */
export async function settle<T>(request: Promise<HttpResponse<T>>): Promise<HttpResponse<T>> {
  try {
    return await request
  } catch (error) {
    const response = (error as { response?: HttpResponse<T> }).response
    if (response) {
      return response
    }
    throw error
  }
}
