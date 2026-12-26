// test/helpers/direccionesLan.mjs
// IPv4 de este equipo como las calculaba el servidor de Node, para comparar con rust/cocora-server/src/red_local.rs.
// Adaptadores virtuales (VirtualBox, Hyper-V/WSL, VMware, Docker): su IP no sirve a otros equipos de la red
const VIRTUAL_MAC = [/^0a:00:27/i, /^08:00:27/i, /^00:15:5d/i, /^00:50:56/i, /^00:0c:29/i, /^00:05:69/i, /^02:42/i];
const VIRTUAL_NAME = /vEthernet|VirtualBox|VMware|Hyper-V|WSL|docker|Loopback/i;

/**
 * IPv4 de la red local a partir de os.networkInterfaces(): primero las reales (192.168.x, 10.x, otras) y al final las
 * de adaptadores virtuales, marcadas para no confundir a quien las comparte.
 * @param {Record<string, Array<{ family: string | number, internal: boolean, address: string, mac?: string }> | undefined>} ifaces
 * @returns {Array<{ address: string, interface: string, virtual: boolean }>}
 */
export function lanAddressesFrom(ifaces) {
  const out = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    for (const n of entries || []) {
      if ((n.family !== 'IPv4' && n.family !== 4) || n.internal) continue;
      const virtual = VIRTUAL_NAME.test(name) || VIRTUAL_MAC.some((re) => re.test(n.mac || ''));
      out.push({ address: n.address, interface: virtual ? `${name} · virtual` : name, virtual });
    }
  }
  const score = (a) => (a.virtual ? 10 : 0) + (a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2);
  return out.sort((a, b) => score(a) - score(b));
}
