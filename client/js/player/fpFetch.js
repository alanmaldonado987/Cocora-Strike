// client/js/player/fpFetch.js
// Descarga de los archivos de primera persona (packs.json y los GLB de client/assets/models/fp/, fpPackRig.js) con un
// tiempo límite de INACTIVIDAD: se corta solo si pasan `idleMs` sin cabeceras o sin bytes nuevos. Con un límite total
// (antes 12 s) una descarga lenta pero que avanza (red móvil, la precarga de ~9 MB compitiendo con la partida) fallaba
// a medias; una red atascada sigue contando como fallo (se ve el viewmodel de siempre y se reintenta, fpPackState.js).

/** Tiempo (ms) sin cabeceras ni bytes nuevos tras el que una descarga de primera persona cuenta como fallo. */
export const FP_FETCH_IDLE_MS = 10000;

/**
 * Bytes de `url`; rechaza con el código HTTP o si se queda `idleMs` sin recibir nada (y aborta la petición).
 * @param {string} url
 * @param {number} [idleMs]
 * @param {typeof fetch} [fetchFn]
 * @returns {Promise<ArrayBuffer>}
 */
export async function fetchBytesIdle(url, idleMs = FP_FETCH_IDLE_MS, fetchFn = globalThis.fetch) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  /** @type {ReadableStreamDefaultReader<Uint8Array> | null} */
  let reader = null;
  let stalled = false;
  let timer = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined);
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      ctrl?.abort();
      reader?.cancel().catch(() => {});
    }, idleMs);
  };
  const stallError = () => new Error(`${url}: sin datos en ${idleMs} ms`);
  arm();
  try {
    const res = await fetchFn(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (stalled) throw stallError();
    if (!res.ok) {
      // Sin leer el cuerpo de la página de error: se cancela para que no siga bajando ni retenga la conexión
      res.body?.cancel?.().catch(() => {});
      throw new Error(`${url}: HTTP ${res.status}`);
    }
    reader = res.body?.getReader?.() ?? null;
    // Sin cuerpo legible por trozos (navegadores viejos): el tiempo cuenta desde las cabeceras hasta el final
    if (!reader) {
      arm();
      return await res.arrayBuffer();
    }
    /** @type {Uint8Array[]} */
    const chunks = [];
    let size = 0;
    arm();
    for (;;) {
      const { done, value } = await reader.read();
      if (stalled) throw stallError();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
      arm();
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.byteLength;
    }
    return out.buffer;
  } catch (err) {
    throw stalled ? stallError() : err;
  } finally {
    clearTimeout(timer);
  }
}
