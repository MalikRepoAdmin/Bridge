export type MetricLabels = Record<string, string | number | boolean>;
export type MetricType = 'counter' | 'gauge' | 'histogram';

export interface CounterSample {
  name: string;
  labels: Record<string, string>;
  value: number;
}

export interface GaugeSample {
  name: string;
  labels: Record<string, string>;
  value: number;
}

export interface HistogramBucketSample {
  /** Batas atas bucket (detik); bucket `+Inf` ditambahkan saat ekspor Prometheus. */
  le: number;
  count: number;
}

export interface HistogramSample {
  name: string;
  labels: Record<string, string>;
  count: number;
  sum: number;
  buckets: HistogramBucketSample[];
}

export interface MetricsSnapshot {
  service: string;
  timestamp: string;
  counters: CounterSample[];
  gauges: GaugeSample[];
  histograms: HistogramSample[];
}

export interface MetricsRegistryOptions {
  service: string;
  defaultBuckets?: readonly number[];
  now?: () => Date;
}

/** Bucket default (detik) yang mencakup latensi API, panggilan AI, dan tugas async. */
export const DEFAULT_HISTOGRAM_BUCKETS: readonly number[] = Object.freeze([
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300,
]);

interface StoredHistogram {
  labels: Record<string, string>;
  count: number;
  sum: number;
  bucketCounts: number[];
}

function normalizeLabels(labels?: MetricLabels): Record<string, string> {
  const normalized: Record<string, string> = {};
  if (!labels) return normalized;

  for (const key of Object.keys(labels).sort()) {
    const value = labels[key];
    if (value !== undefined && value !== null) {
      normalized[key] = String(value);
    }
  }

  return normalized;
}

function labelKey(labels: Record<string, string>): string {
  return JSON.stringify(labels);
}

function sortByMetric<T extends { name: string; labels: Record<string, string> }>(
  items: T[],
): T[] {
  return items.sort(
    (a, b) =>
      a.name.localeCompare(b.name) || labelKey(a.labels).localeCompare(labelKey(b.labels)),
  );
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toPrecision(12));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function escapeLabelValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

function prometheusLabels(labels: Record<string, string>): string {
  const keys = Object.keys(labels).sort();
  if (keys.length === 0) return '';
  const pairs = keys.map((key) => `${key}="${escapeLabelValue(labels[key] ?? '')}"`);
  return `{${pairs.join(',')}}`;
}

/**
 * Registry metrik ringan tanpa dependensi eksternal.
 *
 * Mendukung counter, gauge, dan histogram dengan label terbatas, serta ekspor
 * Prometheus text format dan snapshot JSON untuk dasbor/pengujian
 * (NFR-OBS-02, TRD-00 §9).
 */
export class MetricsRegistry {
  readonly service: string;
  private readonly defaultBuckets: readonly number[];
  private readonly now: () => Date;

  private readonly counters = new Map<string, CounterSample>();
  private readonly gauges = new Map<string, GaugeSample>();
  private readonly histograms = new Map<string, StoredHistogram>();

  constructor(options: MetricsRegistryOptions) {
    this.service = options.service;
    this.defaultBuckets = [...(options.defaultBuckets ?? DEFAULT_HISTOGRAM_BUCKETS)]
      .filter((bucket) => Number.isFinite(bucket) && bucket > 0)
      .sort((a, b) => a - b);
    this.now = options.now ?? (() => new Date());
  }

  increment(name: string, labels?: MetricLabels, value = 1): void {
    if (!Number.isFinite(value) || value <= 0) return;
    const normalized = normalizeLabels(labels);
    const key = `${name}\u0000${labelKey(normalized)}`;
    const existing = this.counters.get(key);
    if (existing) {
      existing.value += value;
    } else {
      this.counters.set(key, { name, labels: normalized, value });
    }
  }

  setGauge(name: string, labels: MetricLabels | undefined, value: number): void {
    if (!Number.isFinite(value)) return;
    const normalized = normalizeLabels(labels);
    const key = `${name}\u0000${labelKey(normalized)}`;
    this.gauges.set(key, { name, labels: normalized, value });
  }

  observe(name: string, labels: MetricLabels | undefined, value: number): void {
    if (!Number.isFinite(value)) return;

    const normalized = normalizeLabels(labels);
    const key = `${name}\u0000${labelKey(normalized)}`;
    let stored = this.histograms.get(key);

    if (!stored) {
      stored = {
        labels: normalized,
        count: 0,
        sum: 0,
        bucketCounts: this.defaultBuckets.map(() => 0),
      };
      this.histograms.set(key, stored);
    }

    const observed = Math.max(0, value);
    stored.count += 1;
    stored.sum += observed;

    for (let i = 0; i < this.defaultBuckets.length; i += 1) {
      if (observed <= this.defaultBuckets[i]!) {
        stored.bucketCounts[i] = (stored.bucketCounts[i] ?? 0) + 1;
      }
    }
  }

  getCounter(name: string, labels?: MetricLabels): number {
    const key = `${name}\u0000${labelKey(normalizeLabels(labels))}`;
    return this.counters.get(key)?.value ?? 0;
  }

  getGauge(name: string, labels?: MetricLabels): number | undefined {
    const key = `${name}\u0000${labelKey(normalizeLabels(labels))}`;
    return this.gauges.get(key)?.value;
  }

  getHistogram(name: string, labels?: MetricLabels): HistogramSample | undefined {
    const key = `${name}\u0000${labelKey(normalizeLabels(labels))}`;
    const stored = this.histograms.get(key);
    if (!stored) return undefined;

    return {
      name,
      labels: { ...stored.labels },
      count: stored.count,
      sum: Number(stored.sum.toPrecision(12)),
      buckets: this.defaultBuckets.map((le, index) => ({
        le,
        count: stored.bucketCounts[index] ?? 0,
      })),
    };
  }

  snapshot(): MetricsSnapshot {
    return {
      service: this.service,
      timestamp: this.now().toISOString(),
      counters: sortByMetric(
        [...this.counters.values()].map((sample) => ({
          ...sample,
          labels: { ...sample.labels },
        })),
      ),
      gauges: sortByMetric(
        [...this.gauges.values()].map((sample) => ({
          ...sample,
          labels: { ...sample.labels },
        })),
      ),
      histograms: sortByMetric(
        [...this.histograms.entries()].map(([key, stored]) => ({
          name: key.slice(0, key.indexOf('\u0000')),
          labels: { ...stored.labels },
          count: stored.count,
          sum: Number(stored.sum.toPrecision(12)),
          buckets: this.defaultBuckets.map((le, index) => ({
            le,
            count: stored.bucketCounts[index] ?? 0,
          })),
        })),
      ),
    };
  }

  toJSON(): MetricsSnapshot {
    return this.snapshot();
  }

  /**
   * Ekspor Prometheus text exposition format (v0.0.4).
   * Nama metrik harus sudah mengikuti konvensi Prometheus (mis. akhiran `_total`).
   */
  toPrometheus(): string {
    const snapshot = this.snapshot();
    const blocks: string[] = [];

    const countersByName = new Map<string, CounterSample[]>();
    for (const sample of snapshot.counters) {
      const list = countersByName.get(sample.name) ?? [];
      list.push(sample);
      countersByName.set(sample.name, list);
    }

    const gaugesByName = new Map<string, GaugeSample[]>();
    for (const sample of snapshot.gauges) {
      const list = gaugesByName.get(sample.name) ?? [];
      list.push(sample);
      gaugesByName.set(sample.name, list);
    }

    const histogramsByName = new Map<string, HistogramSample[]>();
    for (const sample of snapshot.histograms) {
      const list = histogramsByName.get(sample.name) ?? [];
      list.push(sample);
      histogramsByName.set(sample.name, list);
    }

    const metricNames = [
      ...new Set([
        ...countersByName.keys(),
        ...gaugesByName.keys(),
        ...histogramsByName.keys(),
      ]),
    ].sort();

    for (const name of metricNames) {
      const counters = countersByName.get(name);
      if (counters) {
        blocks.push(`# TYPE ${name} counter`);
        for (const sample of counters) {
          blocks.push(`${name}${prometheusLabels(sample.labels)} ${formatNumber(sample.value)}`);
        }
      }

      const gauges = gaugesByName.get(name);
      if (gauges) {
        blocks.push(`# TYPE ${name} gauge`);
        for (const sample of gauges) {
          blocks.push(`${name}${prometheusLabels(sample.labels)} ${formatNumber(sample.value)}`);
        }
      }

      const histograms = histogramsByName.get(name);
      if (histograms) {
        blocks.push(`# TYPE ${name} histogram`);
        for (const sample of histograms) {
          for (const bucket of sample.buckets) {
            blocks.push(
              `${name}_bucket${prometheusLabels({ ...sample.labels, le: formatNumber(bucket.le) })} ${bucket.count}`,
            );
          }
          blocks.push(
            `${name}_bucket${prometheusLabels({ ...sample.labels, le: '+Inf' })} ${sample.count}`,
          );
          blocks.push(`${name}_sum${prometheusLabels(sample.labels)} ${formatNumber(sample.sum)}`);
          blocks.push(`${name}_count${prometheusLabels(sample.labels)} ${sample.count}`);
        }
      }
    }

    return blocks.length > 0 ? `${blocks.join('\n')}\n` : '';
  }

  reset(): void {
    this.counters.clear();
    this.gauges.clear();
    this.histograms.clear();
  }
}
