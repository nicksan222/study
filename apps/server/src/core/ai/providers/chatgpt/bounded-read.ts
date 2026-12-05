import { StudyError } from '../../../../api/errors.ts';

/** Reads a whole response body, refusing one larger than `maxBytes`. */
export async function readBounded(response: Response, maxBytes: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();

  if (!reader) return new Uint8Array();

  const chunks: Uint8Array[] = [];
  let size = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) break;

    size += value.byteLength;

    if (size > maxBytes) {
      await reader.cancel();

      throw new StudyError('transient', 'Response exceeds its size limit');
    }

    chunks.push(value);
  }

  const bytes = new Uint8Array(size);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
}

/** Limits a streamed body to `maxBytes`, failing the stream beyond it. */
export function boundedStream(maxBytes: number): TransformStream<Uint8Array, Uint8Array> {
  let size = 0;

  return new TransformStream({
    transform(chunk, controller) {
      size += chunk.byteLength;

      if (size > maxBytes)
        controller.error(new StudyError('transient', 'Response exceeds its size limit'));
      else controller.enqueue(chunk);
    }
  });
}
