export interface RenderedTemplateContent {
  subject: string;
  html: string;
  text: string;
  /** Ringkasan aman (tanpa token/PII) untuk body notifikasi & log. */
  summary: string;
}
