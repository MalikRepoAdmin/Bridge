const rawMock = import.meta.env.VITE_USE_MOCK;

export const IS_MOCK_MODE: boolean =
  rawMock === undefined ? import.meta.env.DEV : rawMock === "true";

export const API_BASE_URL: string =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, "") || "/api/v1";
