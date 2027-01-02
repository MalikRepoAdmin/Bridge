import { toast } from "sonner";
import { API_BASE_URL } from "@/lib/env";

export interface ApiErrorDetail {
  field?: string;
  code?: string;
  message?: string;
  [key: string]: unknown;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    request_id?: string;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[];
  readonly requestId?: string;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    requestId?: string;
  }) {
    super(params.message);
    this.name = "ApiError";
    this.status = params.status;
    this.code = params.code;
    this.details = params.details ?? [];
    this.requestId = params.requestId;
  }
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const AUTH_NO_RETRY_PATHS = new Set(["/auth/login", "/auth/register", "/auth/refresh", "/auth/logout"]);

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const cookies = document.cookie.split("; ");
  for (const entry of cookies) {
    const idx = entry.indexOf("=");
    if (idx === -1) continue;
    if (entry.slice(0, idx) === name) {
      return decodeURIComponent(entry.slice(idx + 1));
    }
  }
  return null;
}

let refreshPromise: Promise<boolean> | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function registerUnauthorizedHandler(handler: () => void) {
  onUnauthorizedCallback = handler;
}

async function tryRefreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const headers = new Headers();
        const csrf = readCookie("bridge_csrf");
        if (csrf) headers.set("X-CSRF-Token", csrf);

        const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: "POST",
          credentials: "include",
          headers,
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function parseError(res: Response): Promise<ApiError> {
  let payload: Partial<ApiErrorPayload> | null = null;
  try {
    payload = (await res.json()) as Partial<ApiErrorPayload>;
  } catch {
    // Response body bukan JSON valid; lanjut dengan fallback pesan status HTTP.
  }

  const errObj = payload?.error;
  const fallbackCodeByStatus: Record<number, string> = {
    400: "VALIDATION_ERROR",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    409: "CONFLICT",
    422: "VALIDATION_ERROR",
    429: "RATE_LIMITED",
    503: "AI_UNAVAILABLE",
  };
  const fallbackMessageByStatus: Record<number, string> = {
    400: "Data yang dikirim belum valid. Periksa kembali isian formulir Anda.",
    401: "Sesi Anda telah berakhir. Silakan masuk kembali.",
    403: "Anda tidak memiliki izin untuk melakukan tindakan ini.",
    404: "Data yang diminta tidak ditemukan.",
    409: "Terjadi konflik data. Muat ulang halaman lalu coba kembali.",
    422: "Data belum memenuhi ketentuan. Periksa kembali isian Anda.",
    429: "Kuota permintaan Anda sementara habis. Mohon tunggu sejenak sebelum mencoba lagi.",
    503: "Layanan AI sedang tidak tersedia. Silakan coba beberapa saat lagi.",
  };

  const code = errObj?.code ?? fallbackCodeByStatus[res.status] ?? "INTERNAL_ERROR";
  const message =
    errObj?.message ??
    fallbackMessageByStatus[res.status] ??
    "Terjadi kesalahan pada server. Silakan coba lagi.";

  return new ApiError({
    status: res.status,
    code,
    message,
    details: errObj?.details ?? [],
    requestId: errObj?.request_id ?? res.headers.get("X-Request-ID") ?? undefined,
  });
}

function handleSpecialErrors(err: ApiError, silent?: boolean) {
  if (silent) return;
  if (err.status === 503 || err.code === "AI_UNAVAILABLE") {
    toast.error("Layanan AI sedang tidak tersedia", {
      description:
        err.message ||
        "Fitur AI sedang mengalami gangguan sementara. Data Anda tetap aman, silakan coba lagi nanti.",
    });
  } else if (err.status === 429 || err.code === "RATE_LIMITED") {
    toast.warning("Batas permintaan tercapai", {
      description:
        err.message ||
        "Kuota permintaan sementara habis. Tunggu beberapa saat lalu ulangi kembali.",
    });
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  /** Nonaktifkan toast otomatis untuk 503 / 429 bila ditangani sendiri oleh komponen. */
  silentErrorToast?: boolean;
  /** Jangan paksa window.location.assign("/login") saat 401 (mis. saat rehidrasi /auth/me). */
  skipUnauthorizedRedirect?: boolean;
  /** Internal flag untuk mencegah loop retry lebih dari 1 kali. */
  _retried?: boolean;
}

export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const {
    body,
    headers: rawHeaders,
    method = "GET",
    silentErrorToast,
    skipUnauthorizedRedirect,
    _retried,
    ...rest
  } = options;
  const upperMethod = method.toUpperCase();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${API_BASE_URL}${normalizedPath}`;

  const headers = new Headers(rawHeaders);
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

  if (body !== undefined && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (MUTATING_METHODS.has(upperMethod)) {
    const csrf = readCookie("bridge_csrf");
    if (csrf && !headers.has("X-CSRF-Token")) {
      headers.set("X-CSRF-Token", csrf);
    }
  }

  const res = await fetch(url, {
    ...rest,
    method: upperMethod,
    credentials: "include",
    headers,
    body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
  });

  if (res.status === 401 && !_retried && !AUTH_NO_RETRY_PATHS.has(normalizedPath)) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, _retried: true });
    }
    onUnauthorizedCallback?.();
    if (
      !skipUnauthorizedRedirect &&
      typeof window !== "undefined" &&
      window.location.pathname !== "/login"
    ) {
      window.location.assign("/login");
    }
  }

  if (!res.ok) {
    const apiErr = await parseError(res);
    handleSpecialErrors(apiErr, silentErrorToast);
    throw apiErr;
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export const apiClient = {
  get: <T>(path: string, options?: ApiRequestOptions) =>
    apiFetch<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    apiFetch<T>(path, { ...options, method: "POST", body }),
  put: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    apiFetch<T>(path, { ...options, method: "PUT", body }),
  patch: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    apiFetch<T>(path, { ...options, method: "PATCH", body }),
  delete: <T>(path: string, options?: ApiRequestOptions) =>
    apiFetch<T>(path, { ...options, method: "DELETE" }),
};
