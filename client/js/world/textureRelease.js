// client/js/world/textureRelease.js
// Memoria: GLTFLoader decodifica las imágenes de los GLB en ImageBitmap y three las sube a la GPU, pero el bitmap se
// queda en la RAM para siempre (unas 390 MB en el mapa completo, auditoría A5). En la Iris Xe la "GPU" es la misma RAM:
// cada textura costaba dos veces. Aquí se suelta la copia de la CPU en cuanto three la subió (texture.onUpdate), y se
// guarda de dónde salió (GLB e índice de imagen) para volver a decodificarla cuando haga falta.
//
// Solo para texturas que dibuja el renderizador principal: un contexto WebGL no comparte texturas con otro, y el
// escaparate de la sala, la armería y los retratos suben las suyas aparte (por eso las armas y los personajes no entran).
//
// Una textura soltada NO se puede volver a subir: three (r187, WebGLTextures.setTexture2D) avisa en cada dibujo de que
// no hay imagen y no enlaza nada (se ve negra). Eso pasa con CUALQUIER clon (Texture.copy marca needsUpdate aunque el
// muestreo sea idéntico), con needsUpdate = true o al subirla a otro contexto. Por eso cada textura registrada:
//  - al clonarse, deja de soltar su imagen (y el clon queda registrado igual); si ya estaba soltada, se avisa una vez
//    con un error que nombra la textura y se vuelve a leer del GLB;
//  - si three la pide sin imagen (lee texture.image para subirla), recibe al momento una imagen de 1×1 del color neutro
//    del mapa (sin avisos ni negro: color plano un momento), se avisa una vez y se relee del GLB.
// Mejor aún, quien vaya a clonar o cambiar una textura del mundo: keepCocoraTextureImage(tex) antes de que se suba.
//
// Pérdida del contexto principal (reinicio de la GPU, TDR): restoreAll() pone al momento la imagen de 1×1 en todas las
// soltadas y las relee de sus GLB, 3 a la vez.
//
// Lógica sin three ni DOM (se prueba en Node): la descarga, el decodificador y las imágenes de relleno se inyectan.

/** Imágenes que se decodifican a la vez al recuperarlas. */
export const RESTORE_PARALLEL = 3;

/**
 * Contenedor GLB: JSON y trozo binario.
 * @param {ArrayBuffer} buffer
 * @returns {{ json: any, bin: Uint8Array | null }}
 */
export function parseGlbContainer(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) throw new Error('no es un GLB');
  let json = null;
  let bin = null;
  let offset = 12;
  const total = Math.min(view.getUint32(8, true), view.byteLength);
  while (offset + 8 <= total) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, start, length)));
    else if (type === 0x004e4942) bin = new Uint8Array(buffer, start, length);
    offset = start + length;
  }
  if (!json) throw new Error('GLB sin JSON');
  return { json, bin };
}

/**
 * Índice de imagen de una textura glTF (con EXT_texture_webp / EXT_texture_avif, la imagen de la extensión: es la que
 * carga GLTFLoader cuando el navegador la soporta).
 * @param {any} json
 * @param {number} textureIndex
 * @returns {number | null}
 */
export function gltfImageIndex(json, textureIndex) {
  const def = json?.textures?.[textureIndex];
  if (!def) return null;
  const ext = def.extensions || {};
  const src = ext.EXT_texture_webp?.source ?? ext.EXT_texture_avif?.source ?? def.source;
  return Number.isInteger(src) ? src : null;
}

/**
 * Bytes (o dirección) de una imagen del GLB, para volver a decodificarla. null si no se puede (bufferView comprimido).
 * @param {any} json
 * @param {Uint8Array | null} bin
 * @param {number} imageIndex
 * @returns {{ bytes: Uint8Array, mimeType: string } | { uri: string } | null}
 */
export function gltfImageSource(json, bin, imageIndex) {
  const img = json?.images?.[imageIndex];
  if (!img) return null;
  if (img.bufferView === undefined) return typeof img.uri === 'string' ? { uri: img.uri } : null;
  const bv = json.bufferViews?.[img.bufferView];
  if (!bv || !bin || bv.buffer !== 0 || bv.extensions?.EXT_meshopt_compression) return null;
  const start = bv.byteOffset || 0;
  if (start + bv.byteLength > bin.byteLength) return null;
  return { bytes: bin.subarray(start, start + bv.byteLength), mimeType: img.mimeType || 'image/png' };
}

/**
 * Parámetros de muestreo que separan texturas en three (r187, WebGLTextures.getTextureCacheKey): dos texturas con la
 * misma imagen y la misma clave comparten la textura de la GPU, y solo la primera dispara onUpdate al subirse.
 * @param {any} t
 */
export function textureUploadKey(t) {
  return [
    t.wrapS, t.wrapT, t.wrapR || 0, t.magFilter, t.minFilter, t.anisotropy, t.internalFormat, t.format, t.type,
    t.generateMipmaps, t.mipmapsAutoUpdate, t.premultiplyAlpha, t.flipY, t.unpackAlignment, t.colorSpace
  ].join();
}

/** Tipo de relleno según el hueco del material: color, brillo (negro), relieve (normal plana) o datos (blanco). */
export function placeholderKindOf(slot) {
  if (slot === 'map') return 'color';
  if (slot === 'emissiveMap') return 'emissive';
  if (slot === 'normalMap') return 'normal';
  return 'data';
}

function closeImage(image) {
  try {
    image?.close?.();
  } catch {
    // ya cerrado
  }
}

/**
 * Registro de imágenes soltadas tras subirlas a la GPU.
 * @param {{
 *   load: (url: string) => Promise<ArrayBuffer>,
 *   decode: (src: { bytes: Uint8Array, mimeType: string } | { uri: string, url: string }) => Promise<any>,
 *   placeholder: (kind: string) => any,
 *   report?: (message: string) => void
 * }} deps
 */
export function createTextureReleaser({ load, decode, placeholder, report = (m) => console.error(m) }) {
  /** Source (imagen compartida por las texturas que la usan) -> entrada */
  const entries = new Map();
  /** Textura (y sus clones) -> entrada */
  const byTexture = new Map();
  let tokenSeq = 0;

  const nameOf = (t, e) => `«${t.name || 'sin nombre'}» (${e.url}, imagen ${e.image})`;

  function keep(e) {
    e.kept = true;
    for (const t of e.textures) if (t.onUpdate === onUpload) t.onUpdate = null;
  }

  // Se llama desde three justo después de subir la textura (WebGLTextures.uploadTexture). La imagen se suelta cuando ya
  // subió una textura con cada muestreo distinto de los que la usan (las de igual muestreo comparten la de la GPU).
  function onUpload(texture) {
    const e = byTexture.get(texture);
    if (!e || e.kept || e.state !== 'live') return;
    e.uploadedKeys.add(textureUploadKey(texture));
    for (const t of e.textures) if (!e.uploadedKeys.has(textureUploadKey(t))) return;
    const image = e.source.data;
    e.source.data = null;
    closeImage(image);
    e.state = 'released';
    e.releasedVersion = e.source.version;
  }

  /** Imagen de relleno al momento (sin avisos de three ni negro) mientras se relee la de verdad. */
  function showPlaceholder(e) {
    e.state = 'placeholder';
    e.source.data = placeholder(e.kind);
  }

  // Algo pidió subir una textura soltada (clon, needsUpdate, otro contexto): error una vez, relleno y relectura
  function onMisuse(t, e, what) {
    if (!e.reported) {
      e.reported = true;
      report(`[textureRelease] ${what} ${nameOf(t, e)} después de soltar su imagen: se vuelve a leer del GLB y ya no se ` +
        'suelta. Llamar a keepCocoraTextureImage(tex) antes de que se suba la primera vez.');
    }
    keep(e);
    if (e.state === 'released') {
      showPlaceholder(e);
      runRestore([e]);
    }
  }

  function hook(t, e) {
    const protoClone = Object.getPrototypeOf(t).clone;
    Object.defineProperty(t, 'image', {
      configurable: true,
      get() {
        if (this.source.data === null && e.state === 'released') {
          // three (r187, setTexture2D) lee la imagen en el primer dibujo de CADA objeto Texture, aunque luego no suba nada:
          // otra textura sobre la misma imagen y con un muestreo ya subido solo enlaza la textura de la GPU que ya existe
          // (la imagen no cambió desde que se soltó). Se le da el relleno sin más: three no lo sube.
          if (e.uploadedKeys.has(textureUploadKey(this)) && this.source.version === e.releasedVersion) return placeholder(e.kind);
          onMisuse(this, e, 'Se pidió subir la textura');
        }
        return this.source.data;
      },
      set(v) {
        this.source.data = v;
      }
    });
    if (typeof protoClone === 'function') {
      t.clone = function () {
        const c = protoClone.call(this);
        e.textures.add(c);
        byTexture.set(c, e);
        hook(c, e);
        if (e.state === 'released') onMisuse(this, e, 'Se clonó la textura');
        else keep(e); // aún con imagen: el clon la necesitará para subirse
        return c;
      };
    }
  }

  /** Copia de los bytes de una imagen del GLB (sin vistas sobre él: así se puede soltar en cuanto lo use su último trabajo). */
  function copyImageSource(glb, image) {
    const found = glb && gltfImageSource(glb.json, glb.bin, image);
    return found && 'bytes' in found ? { bytes: found.bytes.slice(), mimeType: found.mimeType } : found;
  }

  /** Relee las entradas de sus GLB (RESTORE_PARALLEL a la vez); cada una con su turno: si otra relectura la adelanta,
   *  el resultado viejo se cierra y se ignora. */
  async function runRestore(list) {
    const jobs = list.map((e) => ({ e, token: (e.token = ++tokenSeq) }));
    const glbs = new Map(); // url -> Promise<{ json, bin } | null> (un GLB se lee una vez por tanda)
    // Trabajos que quedan por GLB: con el último se suelta su ArrayBuffer (no hasta el final de la tanda)
    const left = new Map();
    for (const { e } of jobs) left.set(e.url, (left.get(e.url) || 0) + 1);
    const done = (url) => {
      const n = left.get(url) - 1;
      left.set(url, n);
      if (n === 0) glbs.delete(url);
    };
    const glbOf = (url) => {
      if (!glbs.has(url)) {
        glbs.set(url, Promise.resolve().then(() => load(url)).then(parseGlbContainer).catch((err) => {
          console.warn('[textureRelease] no se pudo releer', url, err?.message || err);
          return null;
        }));
      }
      return glbs.get(url);
    };
    let restored = 0;
    let next = 0;
    async function worker() {
      while (next < jobs.length) {
        const { e, token } = jobs[next++];
        const src = copyImageSource(await glbOf(e.url), e.image);
        done(e.url);
        if (!src || e.token !== token) continue;
        let image = null;
        try {
          image = await decode('uri' in src ? { uri: src.uri, url: e.url } : src);
        } catch (err) {
          console.warn('[textureRelease] no se pudo decodificar una imagen de', e.url, err?.message || err);
        }
        if (!image) continue;
        if (e.token !== token) {
          closeImage(image); // la adelantó otra relectura
          continue;
        }
        e.source.data = image;
        e.state = 'live';
        e.uploadedKeys.clear();
        // La textura de la GPU se creó al tamaño del relleno (texStorage): se libera para volver a crearla a su tamaño
        for (const t of e.textures) {
          t.dispose?.();
          t.needsUpdate = true;
        }
        restored++;
      }
    }
    await Promise.all(Array.from({ length: Math.min(RESTORE_PARALLEL, jobs.length) }, worker));
    return restored;
  }

  return {
    /**
     * @param {any} texture
     * @param {{ url: string, image: number, kind?: string }} origin kind: placeholderKindOf(hueco del material)
     */
    track(texture, origin) {
      if (!texture?.source || !origin || typeof origin.url !== 'string' || !Number.isInteger(origin.image)) return false;
      if (byTexture.has(texture)) return true;
      const src = texture.source;
      let e = entries.get(src);
      if (!e) {
        e = {
          source: src, url: origin.url, image: origin.image, kind: origin.kind || 'color', textures: new Set(),
          uploadedKeys: new Set(), state: 'live', kept: false, reported: false, token: 0, releasedVersion: -1
        };
        entries.set(src, e);
      }
      e.textures.add(texture);
      byTexture.set(texture, e);
      if (!e.kept) texture.onUpdate = onUpload;
      hook(texture, e);
      return true;
    },
    keepImage(texture) {
      const e = byTexture.get(texture);
      if (e) keep(e);
    },
    isReleased(texture) {
      return byTexture.get(texture)?.state === 'released';
    },
    releasedCount() {
      let n = 0;
      for (const e of entries.values()) if (e.state === 'released') n++;
      return n;
    },
    pendingCount() {
      let n = 0;
      for (const e of entries.values()) if (e.state === 'live' && !e.kept) n++;
      return n;
    },
    /**
     * Contexto WebGL recuperado: three vuelve a subirlo todo. Las soltadas reciben al momento su relleno de 1×1 y se
     * releen de los GLB; las demás vuelven a contar sus subidas desde cero (las del contexto viejo ya no valen).
     * @returns {Promise<number>} imágenes recuperadas
     */
    restoreAll() {
      const list = [];
      for (const e of entries.values()) {
        e.uploadedKeys.clear();
        if (e.state === 'released' || e.state === 'placeholder') {
          showPlaceholder(e);
          // three deja en cada textura el aviso de 'dispose' del contexto muerto (WebGLTextures viejo): al recrearla a su
          // tamaño (dispose) borraría una textura que ya no existe ('object does not belong to this context'). Estas
          // texturas solo las dibuja el renderizador principal, así que todos sus avisos de 'dispose' son de ese contexto.
          for (const t of e.textures) if (t._listeners?.dispose) t._listeners.dispose.length = 0;
          list.push(e);
        }
      }
      return runRestore(list);
    }
  };
}
