// client/js/ui/perfOverlay.js
// Contador de rendimiento para medir antes/después de cada optimización (activar con ?perf en la URL).
// Muestra FPS, peor fotograma, llamadas de dibujo y triángulos de la escena principal (incluida la pasada de
// sombras), memoria de GPU de three, pixelRatio y bloques de vegetación visibles. Solo toca el DOM cada 500 ms.
//
// Importante: renderer.info se reinicia en cada render(), y después de la escena se dibuja el arma en primera
// persona; por eso afterMainRender() debe llamarse justo después de renderer.render(scene, camera).

const REFRESH_MS = 500;

/** Transporte de Socket.IO e intervalo entre instantáneas recibidas (p50/p95/máx, ms). */
function netLine(net) {
  if (!net) return '';
  const st = net.snapshotArrivals?.stats();
  const gaps = st ? ` · instantáneas p50 ${st.p50.toFixed(0)} p95 ${st.p95.toFixed(0)} máx ${st.max.toFixed(0)} ms` : '';
  return `\nred ${net.transportName ?? '-'}${gaps}`;
}

/**
 * @param {{ renderer: any, world: any, net?: any }} deps
 * @returns {{ afterMainRender: () => void, tick: (now: number) => void } | null} null si ?perf no está activo
 */
export function createPerfOverlay({ renderer, world, net = null }) {
  if (!new URLSearchParams(window.location.search).has('perf')) return null;

  const el = document.createElement('pre');
  el.id = 'perf-overlay';
  el.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:9999;margin:0;padding:6px 9px;border-radius:6px;' +
    'background:rgba(0,0,0,.72);color:#b7f7c4;font:12px/1.45 ui-monospace,Consolas,monospace;pointer-events:none';
  document.body.appendChild(el);

  let calls = 0;
  let triangles = 0;
  let maxCalls = 0;
  let windowStart = null;
  let last = null;
  let frames = 0;
  let worst = 0;

  return {
    afterMainRender() {
      // WebGPURenderer: render.calls es acumulado; drawCalls es el del fotograma
      calls = renderer.info.render.drawCalls ?? renderer.info.render.calls;
      triangles = renderer.info.render.triangles;
      if (calls > maxCalls) maxCalls = calls;
    },
    tick(now) {
      if (windowStart === null) {
        windowStart = now;
        last = now;
        return;
      }
      const ms = now - last;
      last = now;
      frames++;
      if (ms > worst) worst = ms;
      if (now - windowStart < REFRESH_MS) return;
      const fps = (frames * 1000) / (now - windowStart);
      const mem = renderer.info.memory;
      const tiles = world.foliageTiles ? `${world.foliageVisibleTiles ?? '?'}/${world.foliageTiles.length}` : '-';
      el.textContent =
        `${fps.toFixed(0)} fps · peor ${worst.toFixed(1)} ms\n` +
        `draw calls ${calls} (máx ${maxCalls}) · ${(triangles / 1000).toFixed(0)}k tri\n` +
        `geo ${mem.geometries} · tex ${mem.textures} · shaders ${renderer.info.programs?.length ?? mem.programs ?? '?'} · ${renderer.userData?.backend ?? ''}\n` +
        `pixelRatio ${renderer.getPixelRatio().toFixed(2)} · escala interna ${renderer.userData?.renderScale?.toFixed(2) ?? '1.00'} · vegetación ${tiles}` +
        ` · detalle ${(world.detailScale ?? 1).toFixed(2)}` +
        netLine(net);
      windowStart = now;
      frames = 0;
      worst = 0;
      maxCalls = 0;
    }
  };
}
