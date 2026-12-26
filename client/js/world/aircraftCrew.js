// client/js/world/aircraftCrew.js
// Tripulación de las aeronaves de transporte con el soldado jugable real (nada de cápsulas ni cubos):
// - Pilotos sentados en las butacas de cabina con la MISMA pose calibrada del jugador en el banco de tropa
//   (cadera sobre el cojín, espalda al respaldo, botas en el piso) y las manos en la cíclica/colectiva o en el mando.
// - Artilleros de pie tras cada afuste: el torso gira con el pan del arma, las manos siguen las empuñaduras (pan,
//   tilt y el retroceso del grupo) y, mientras disparan, hombros y brazos vibran con la cadencia.
// Los constructores de las aeronaves solo dejan anclajes vacíos (rig.crewStations, ver client/js/models/avionesShared.js).
// Coste: una malla con piel por tripulante; los pilotos se posan una vez y los artilleros se actualizan a 30 Hz solo
// si la aeronave está cerca del jugador.

import * as THREE from 'three';
import { createCrewSoldier } from '../player/soldierAvatar.js';

const UPDATE_HZ = 30;
/** Más lejos que esto los artilleros conservan su última pose (no se distingue el detalle). */
const MAX_ANIM_DIST = 150;
/** Parte del giro del afuste que siguen los pies (pasos alrededor del pivote); el resto lo gira el tronco. */
const FEET_FOLLOW = 0.7;
/** Retroceso de manos (m) y frecuencia de la vibración de hombros (Hz) mientras el afuste dispara. */
const RECOIL_HAND_M = 0.006;
const RECOIL_HZ = 18;

const _gl = new THREE.Vector3();
const _gr = new THREE.Vector3();
const _kick = new THREE.Vector3();
const _pos = new THREE.Vector3();

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * @param {{ crewStations?: THREE.Object3D[] } | null} rig aeronave construida (buildAC130Transport / buildCH47Transport)
 */
export function createAircraftCrew(rig) {
  const members = [];
  for (const anchor of rig?.crewStations || []) {
    const info = anchor.userData?.crew;
    if (!info) continue;
    const soldier = createCrewSoldier(info.role);
    if (!soldier) continue; // sin modelo del soldado no se inventa ningún sustituto
    soldier.root.scale.setScalar(1 / info.airScale); // el anclaje vive en el fuselaje a escala "raw"
    anchor.add(soldier.root);
    members.push({ anchor, info, soldier, posed: false, clock: Math.random() * 4 });
  }

  let accum = 1;
  return {
    members,
    /**
     * @param {number} dt
     * @param {{ x: number, y: number, z: number } | null} viewer posición del jugador local (para el nivel de detalle)
     */
    update(dt, viewer = null) {
      if (!members.length) return;
      accum += dt;
      if (accum < 1 / UPDATE_HZ) return;
      const step = accum;
      accum = 0;
      for (const m of members) {
        const { info, soldier } = m;
        if (info.role === 'pilot') {
          if (m.posed) continue;
          soldier.poseSeated({
            seatTopY: info.seatTopY,
            backZ: info.backZ,
            hands: [info.handL ? info.handL.getWorldPosition(_gl) : null, info.handR ? info.handR.getWorldPosition(_gr) : null]
          });
          m.posed = true;
          continue;
        }
        if (m.posed && viewer) {
          m.anchor.getWorldPosition(_pos);
          const dx = _pos.x - viewer.x;
          const dy = _pos.y - viewer.y;
          const dz = _pos.z - viewer.z;
          if (dx * dx + dy * dy + dz * dz > MAX_ANIM_DIST * MAX_ANIM_DIST) continue;
        }
        m.clock += step;
        const mount = info.mount;
        const firing = (mount.flashLevel || 0) > 0.05 || (mount.recoilOffset || 0) > 0.002;
        const recoil = firing ? 0.5 + 0.5 * Math.sin(m.clock * Math.PI * 2 * RECOIL_HZ) : 0;
        // Pies: el artillero se recoloca detrás de las empuñaduras (a standBack) siguiendo la mayor parte del giro
        // del arma; así llega a ellas aunque el afuste gire o se incline mucho
        const delta = wrapAngle(mount.pan.rotation.y - info.basePan);
        const yaw = info.basePan + delta * FEET_FOLLOW;
        info.gripL.getWorldPosition(_gl);
        info.gripR.getWorldPosition(_gr);
        m.anchor.parent.worldToLocal(_pos.addVectors(_gl, _gr).multiplyScalar(0.5));
        m.anchor.rotation.y = yaw;
        m.anchor.position.x = _pos.x - Math.sin(yaw) * info.standBack;
        m.anchor.position.z = _pos.z - Math.cos(yaw) * info.standBack;
        m.anchor.updateWorldMatrix(false, true);
        if (recoil > 0) {
          // Empujón de las manos hacia la culata (eje -Z del grupo de retroceso del arma)
          _kick.set(0, 0, -1).transformDirection(mount.recoil.matrixWorld).multiplyScalar(RECOIL_HAND_M * recoil);
          _gl.add(_kick);
          _gr.add(_kick);
        }
        soldier.poseGunner({ gripL: _gl, gripR: _gr, twist: delta * (1 - FEET_FOLLOW), recoil });
        m.posed = true;
      }
    }
  };
}
