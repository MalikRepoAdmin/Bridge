import { Writable } from 'node:stream';
import type { DestinationStream } from 'pino';

export interface LogCapture {
  destination: DestinationStream;
  raw(): string;
  lines(): Array<Record<string, unknown>>;
}

export function createLogCapture(): LogCapture {
  let buffer = '';
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      buffer += chunk.toString();
      callback();
    },
  }) as unknown as DestinationStream;

  return {
    destination,
    raw: () => buffer,
    lines: () =>
      buffer
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}
