// test/helpers/lootContents.js
// El botín del mapa va dentro de regalos (server/room/loot.js): para contar armas, miras o chalecos hay que mirar
// lo que traen dentro. Devuelve los objetos sueltos y los de cada regalo cerrado (con la posición del regalo).

/** @param {{ loot: Map<string, any> }} room */
export function lootContents(room) {
  const out = [];
  for (const it of room.loot.values()) {
    if (it.type !== 'gift') out.push(it);
    else for (const e of it.contents || []) out.push({ ...e, x: it.x, y: it.y, z: it.z, gift: it.id });
  }
  return out;
}
