import { StandardRPCJsonSerializer, StandardRPCSerializer } from '@orpc/client/standard';
import type { StandardRPCCustomJsonSerializer } from '@orpc/client/standard';
import { z } from 'zod';

export const binaryBytesSchema = z.instanceof(Uint8Array);

function encodeBase64(bytes: Uint8Array) {
  let binary = '';

  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));

  return btoa(binary);
}

function decodeBase64(value: unknown) {
  if (typeof value !== 'string') throw new TypeError('Expected base64 bytes');

  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

/** Encodings beyond oRPC's built-ins; every link, handler and socket must use the same list. */
export const wireJsonSerializers: StandardRPCCustomJsonSerializer[] = [
  {
    type: 20,
    condition: (data) => data instanceof Uint8Array,
    serialize: (data: Uint8Array) => encodeBase64(data),
    deserialize: decodeBase64
  }
];

/** The oRPC wire encoding, shared by HTTP and the live socket so bigints, dates and bytes survive. */
export const wire = new StandardRPCSerializer(
  new StandardRPCJsonSerializer({ customJsonSerializers: wireJsonSerializers })
);
