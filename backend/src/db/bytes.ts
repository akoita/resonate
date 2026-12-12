/**
 * Prisma `Bytes` helpers (#413).
 *
 * Since Prisma 6, `Bytes` columns are typed and returned as `Uint8Array`
 * instead of Node's `Buffer`. Node `Buffer` is a `Uint8Array` subclass, so it
 * can still be written, but TypeScript types a `Buffer` as possibly backed by a
 * `SharedArrayBuffer`, which Prisma's `Uint8Array<ArrayBuffer>` input refuses.
 */

/** Value to write into a `Bytes` column. Zero-copy unless the bytes sit on a shared buffer. */
export function toPrismaBytes(value: Uint8Array): Uint8Array<ArrayBuffer>;
export function toPrismaBytes(value: Uint8Array | null | undefined): Uint8Array<ArrayBuffer> | null | undefined;
export function toPrismaBytes(value: Uint8Array | null | undefined): Uint8Array<ArrayBuffer> | null | undefined {
  if (value == null) return value;
  if (value.buffer instanceof ArrayBuffer) return value as Uint8Array<ArrayBuffer>;
  return new Uint8Array(value);
}

/** A `Bytes` value read from Prisma as a Node `Buffer`, sharing the same memory. */
export function bytesToBuffer(value: Uint8Array): Buffer;
export function bytesToBuffer(value: Uint8Array | null | undefined): Buffer | null | undefined;
export function bytesToBuffer(value: Uint8Array | null | undefined): Buffer | null | undefined {
  if (value == null) return value;
  if (Buffer.isBuffer(value)) return value;
  return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
}
