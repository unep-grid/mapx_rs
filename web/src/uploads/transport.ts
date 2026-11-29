// SPDX-License-Identifier: GPL-3.0-or-later
// Sends a file to the upload pipeline (docs/uploads.md): the upload is
// created, then the file goes in chunks (`PATCH` at an offset) with their
// progress; a failed chunk is tried again after a pause, from the offset the
// server says it has (a broken connection resumes, never restarts); an abort
// cancels the upload on the server. Legacy sent socket chunks of a buffer
// held in memory; here each chunk is a slice of the file, read as it goes.

/** Bytes per `PATCH` (the API takes 16 MiB at most). */
export const CHUNK_BYTES = 8 * 1024 * 1024;
/** Pauses between tries of a failed chunk. */
export const RETRY_MS = [1000, 3000, 10_000, 30_000];

export interface UploadOptions {
  title?: string;
  language?: string;
  sourceSrs?: number;
  enableDownload?: boolean;
  enableWms?: boolean;
  createView?: boolean;
  attribute?: string;
}

/** An upload as the API answers it (the fields read here). */
export interface UploadAnswer {
  id: string;
  offset: number;
  size: number;
  state: string;
}

/** Why sending stopped. */
export type SendError =
  | { kind: 'refused'; status: number; code: string; fields?: Record<string, string> }
  | { kind: 'network' }
  | { kind: 'aborted' };

export class SendFailure extends Error {
  readonly reason: SendError;
  constructor(reason: SendError) {
    super(reason.kind);
    this.reason = reason;
  }
}

/** One `PATCH` of `chunk` at `offset`, with its byte progress. */
export type ChunkSender = (
  url: string,
  offset: number,
  chunk: Blob,
  onProgress: (sent: number) => void,
  signal: AbortSignal,
) => Promise<{ status: number; body: unknown }>;

/** The browser's way, for upload progress (fetch has none). */
export const xhrChunk: ChunkSender = (url, offset, chunk, onProgress, signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new SendFailure({ kind: 'aborted' }));
    const xhr = new XMLHttpRequest();
    xhr.open('PATCH', url);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Upload-Offset', String(offset));
    xhr.setRequestHeader('Content-Type', 'application/offset+octet-stream');
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      const body = (() => {
        try {
          return JSON.parse(xhr.responseText) as unknown;
        } catch {
          return null;
        }
      })();
      resolve({ status: xhr.status, body });
    };
    xhr.onerror = () => reject(new SendFailure({ kind: 'network' }));
    xhr.onabort = () => reject(new SendFailure({ kind: 'aborted' }));
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(chunk);
  });

export interface SendDeps {
  fetchFn?: typeof fetch;
  sendChunk?: ChunkSender;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new SendFailure({ kind: 'aborted' }));
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new SendFailure({ kind: 'aborted' }));
      },
      { once: true },
    );
  });

const codeOf = (body: unknown): string =>
  typeof body === 'object' &&
  body !== null &&
  typeof (body as { error?: unknown }).error === 'string'
    ? (body as { error: string }).error
    : 'unknown';

/**
 * Sends `file` as `filename` to `project`; resolves with the upload once the
 * server has every byte (the import then runs there). `onCreated` gets the
 * upload id first; `onProgress` the bytes the server holds or is receiving.
 */
export async function sendFile(
  project: string,
  file: Blob,
  filename: string,
  options: UploadOptions,
  hooks: {
    onCreated?: (id: string) => void;
    onProgress?: (sent: number, total: number) => void;
    signal: AbortSignal;
    /** An upload made before (a try again): its bytes go on from where the server is. */
    resume?: string;
  },
  { fetchFn = (...a) => fetch(...a), sendChunk = xhrChunk, sleep = wait }: SendDeps = {},
): Promise<UploadAnswer> {
  const base = `/api/projects/${encodeURIComponent(project)}/uploads`;
  const create = async (): Promise<UploadAnswer> => {
    let res: Response;
    try {
      res = await fetchFn(base, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, size: file.size, ...options }),
        signal: hooks.signal,
      });
    } catch {
      throw new SendFailure(hooks.signal.aborted ? { kind: 'aborted' } : { kind: 'network' });
    }
    const created: unknown = await res.json().catch(() => null);
    if (res.status !== 201) {
      const fields = (created as { fields?: Record<string, string> } | null)?.fields;
      throw new SendFailure({
        kind: 'refused',
        status: res.status,
        code: codeOf(created),
        ...(fields ? { fields } : {}),
      });
    }
    return created as UploadAnswer;
  };
  const upload: UploadAnswer = hooks.resume
    ? { id: hooks.resume, offset: 0, size: file.size, state: 'receiving' }
    : await create();
  if (!hooks.resume) hooks.onCreated?.(upload.id);
  const url = `${base}/${encodeURIComponent(upload.id)}`;
  /** Where the server is: asked after a failure. */
  const serverOffset = async (): Promise<number | null> => {
    try {
      const r = await fetchFn(url, { credentials: 'same-origin', signal: hooks.signal });
      if (!r.ok) return null;
      const b = (await r.json()) as UploadAnswer;
      return typeof b.offset === 'number' ? b.offset : null;
    } catch {
      return null;
    }
  };
  /** Cancels on the server; a chunk still holding the upload answers 409 a moment: tried again. */
  const cancel = async () => {
    for (let i = 0; i < 4; i++) {
      const r = await fetchFn(url, { method: 'DELETE', credentials: 'same-origin' }).catch(
        () => null,
      );
      if (r && r.status !== 409) return;
      await new Promise((ok) => setTimeout(ok, 1000));
    }
  };
  let offset = hooks.resume ? ((await serverOffset()) ?? 0) : 0;
  let failures = 0;
  try {
    while (offset < file.size) {
      if (hooks.signal.aborted) throw new SendFailure({ kind: 'aborted' });
      const end = Math.min(offset + CHUNK_BYTES, file.size);
      let answer: { status: number; body: unknown } | null = null;
      try {
        answer = await sendChunk(
          url,
          offset,
          file.slice(offset, end),
          (sent) => hooks.onProgress?.(offset + sent, file.size),
          hooks.signal,
        );
      } catch (e) {
        if (e instanceof SendFailure && e.reason.kind === 'aborted') throw e;
        answer = null;
      }
      if (answer && answer.status === 200) {
        offset = (answer.body as UploadAnswer).offset;
        failures = 0;
        hooks.onProgress?.(offset, file.size);
        continue;
      }
      // Another offset: resume from the server's one.
      if (answer && answer.status === 409 && codeOf(answer.body) === 'offset_mismatch') {
        const at = (answer.body as { upload?: UploadAnswer }).upload?.offset;
        if (typeof at === 'number') {
          offset = at;
          continue;
        }
      }
      // A refusal no try can fix (a chunk cut short, `broken`, is tried again).
      if (
        answer &&
        [400, 401, 403, 404, 413].includes(answer.status) &&
        codeOf(answer.body) !== 'broken'
      ) {
        throw new SendFailure({
          kind: 'refused',
          status: answer.status,
          code: codeOf(answer.body),
        });
      }
      if (failures >= RETRY_MS.length) throw new SendFailure({ kind: 'network' });
      await sleep(RETRY_MS[failures] ?? 30_000, hooks.signal);
      failures += 1;
      offset = (await serverOffset()) ?? offset;
    }
  } catch (e) {
    if (e instanceof SendFailure && e.reason.kind === 'aborted') await cancel();
    throw e;
  }
  return { ...upload, offset };
}
