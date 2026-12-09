// client/js/world/textureRelease.js
// Memoria: GLTFLoader decodifica las imágenes de los GLB en ImageBitmap y three las sube a la GPU, pero el bitmap se
// queda en la RAM para siempre (unas 390 MB en el mapa completo, auditoría A5). En la Iris Xe la "GPU" es la misma RAM:
// cada textura costaba dos veces. Aquí se suelta la copia de la CPU en cuanto three la subió (texture.onUpdate), y se
// guarda de dónde salió (GLB e índice de imagen) para volver a decodificarla si el contexto WebGL se pierde.
//
// Solo para texturas que dibuja el renderizador principal: un contexto WebGL no comparte texturas con otro, y el
// escaparate de la sala, la armería y los retratos suben las suyas aparte (por eso las armas y los personajes no entran).
// Una textura soltada no se puede clonar con otros parámetros de muestreo (filtro, anisotropía, envoltura, espacio de
// color): el clon pediría subir la imagen otra vez. Quien lo necesite, que llame antes a keepImage().
//
// Lógica sin three ni DOM (se prueba en Node): el decodificador y la descarga se inyectan.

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
 * Registro de imágenes soltadas tras subirlas a la GPU.
 * @returns {{
 *   track: (texture: any, origin: { url: string, image: number }) => boolean,
 *   keepImage: (texture: any) => void,
 *   isReleased: (texture: any) => boolean,
 *   releasedCount: () => number,
 *   pendingCount: () => number,
 *   restore: (load: (url: string) => Promise<ArrayBuffer>, decode: (src: { bytes: Uint8Array, mimeType: string } | { uri: string, url: string }) => Promise<any>) => Promise<number>
 * }}
 */
export function createTextureReleaser() {
  /** Source (imagen compartida por las texturas que la usan) -> entrada */
  const entries = new Map();
  /** Textura -> entrada */
  const byTexture = new Map();

  function closeImage(image) {
    try {
      image?.close?.();
    } catch {
      // ya cerrado
    }
  }

  // Se llama desde three justo después de subir la textura (WebGLTextures.uploadTexture). Con varias texturas sobre la
  // misma imagen (mismo Source, otro muestreo) la imagen se suelta cuando ya subieron todas.
  function onUpload(texture) {
    const e = byTexture.get(texture);
    if (!e || e.kept) return;
    e.uploaded.add(texture);
    if (e.released || e.uploaded.size < e.textures.size) return;
    const image = texture.source.data;
    texture.source.data = null; // three avisa (y no sube nada) si alguien vuelve a pedir la subida
    closeImage(image);
    e.released = true;
  }

  return {
    track(texture, origin) {
      if (!texture?.source || !origin || typeof origin.url !== 'string' || !Number.isInteger(origin.image)) return false;
      if (byTexture.has(texture)) return true;
      const src = texture.source;
      let e = entries.get(src);
      if (!e) {
        e = { source: src, url: origin.url, image: origin.image, textures: new Set(), uploaded: new Set(), released: false, kept: false };
        entries.set(src, e);
      }
      e.textures.add(texture);
      byTexture.set(texture, e);
      texture.onUpdate = onUpload;
      return true;
    },
    keepImage(texture) {
      const e = byTexture.get(texture);
      if (!e) return;
      e.kept = true;
      for (const t of e.textures) if (t.onUpdate === onUpload) t.onUpdate = null;
    },
    isReleased(texture) {
      return Boolean(byTexture.get(texture)?.released);
    },
    releasedCount() {
      let n = 0;
      for (const e of entries.values()) if (e.released) n++;
      return n;
    },
    pendingCount() {
      let n = 0;
      for (const e of entries.values()) if (!e.released && !e.kept) n++;
      return n;
    },
    async restore(load, decode) {
      const byUrl = new Map();
      for (const e of entries.values()) {
        if (!e.released) continue;
        if (!byUrl.has(e.url)) byUrl.set(e.url, []);
        byUrl.get(e.url).push(e);
      }
      let restored = 0;
      for (const [url, list] of byUrl) {
        let glb;
        try {
          glb = parseGlbContainer(await load(url));
        } catch (err) {
          console.warn('[textureRelease] no se pudo releer', url, err?.message || err);
          continue;
        }
        for (const e of list) {
          const src = gltfImageSource(glb.json, glb.bin, e.image);
          if (!src) continue;
          try {
            const image = await decode('uri' in src ? { uri: src.uri, url } : src);
            if (!image) continue;
            e.source.data = image;
            e.released = false;
            e.uploaded.clear();
            for (const t of e.textures) t.needsUpdate = true; // se vuelve a soltar al subirla (onUpload)
            restored++;
          } catch (err) {
            console.warn('[textureRelease] no se pudo decodificar una imagen de', url, err?.message || err);
          }
        }
      }
      return restored;
    }
  };
}
