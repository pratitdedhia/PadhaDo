export interface ParsedApiError {
  message: string;
  code: string | null;
  requestId: string | null;
  isNetworkError: boolean;
}

export async function readApiError(
  res: Response,
  fallbackMessage: string
): Promise<ParsedApiError> {
  const headerReqId = res.headers.get("X-Request-Id");
  try {
    const data = (await res.json()) as Record<string, unknown>;
    const message =
      typeof data.error === "string" && data.error.trim()
        ? data.error.trim()
        : fallbackMessage;
    const code =
      typeof data.code === "string" && data.code.trim()
        ? data.code.trim()
        : `HTTP_${res.status}`;
    const requestId =
      typeof data.requestId === "string" && data.requestId.trim()
        ? data.requestId.trim()
        : headerReqId;

    return {
      message,
      code,
      requestId: requestId ?? null,
      isNetworkError: false,
    };
  } catch {
    return {
      message: fallbackMessage,
      code: `HTTP_${res.status}`,
      requestId: headerReqId,
      isNetworkError: false,
    };
  }
}

export function formatParsedApiError(err: ParsedApiError): string {
  if (err.requestId && !err.message.includes(err.requestId)) {
    return `${err.message} (Code: ${err.requestId})`;
  }
  if (!err.requestId && err.code) {
    return `${err.message} (${err.code})`;
  }
  return err.message;
}

export async function getResponseErrorMessage(
  res: Response,
  fallbackMessage: string
): Promise<string> {
  const parsed = await readApiError(res, fallbackMessage);
  return formatParsedApiError(parsed);
}

/**
 * Formats client fetch failures.
 * Produces "Network error..." ONLY when offline, timed out, or fetch rejected before a response.
 */
export function getCatchErrorMessage(
  err: unknown,
  action = "connecting to PadhaDo"
): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "Network error — you seem to be offline. Check your connection and try again.";
  }

  if (
    err instanceof DOMException &&
    (err.name === "AbortError" || err.name === "TimeoutError")
  ) {
    return `Network error — timed out while ${action}. Please try again.`;
  }

  if (err instanceof TypeError) {
    return `Network error while ${action}. Please check your internet connection and try again.`;
  }

  if (err instanceof Error && /failed to fetch|networkerror|load failed/i.test(err.message)) {
    return `Network error while ${action}. Please check your internet connection and try again.`;
  }

  return `Could not finish ${action}. Please try again.`;
}
