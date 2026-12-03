# Caja militar al morir (diseño corto)

**Por qué:** en Free Fire / PUBG / Warzone, matar a alguien da su equipo; hoy en CocoraStrike al morir solo caen
sueltos la mejor arma y un botiquín. Es el primero de 5 proyectos (caja → paquete aéreo C-130 → Javelin → apoyo
aéreo → vehículos) y crea la caja con inventario que reutiliza el paquete aéreo.

**Qué:** al morir aparece una caja militar (modelo Meshy, verde oliva, haz de luz) con todo lo que llevaba:
cada arma desbloqueada (con su modelo y la munición de su cargador; lanzacohetes y morteros con su munición propia),
la reserva común de munición, botiquines, vendas y explosivos. Los bots también la sueltan. Dura toda la partida y
desaparece al vaciarse. Quien abandona desde el avión no suelta nada.

**Saqueo (decisión del usuario):** E abre una lista con el contenido; clic (o tecla 1–9) toma una cosa,
«Tomar todo» toma lo que quepa. Lo que no cabe (topes de botiquines, vendas, explosivos) se queda en la caja.

**Enfoques considerados:** (1) caja con lista — elegido; (2) E toma todo sin panel — rápido pero no deja elegir;
(3) esparcir todo por el suelo como Warzone — el usuario pidió una caja.

**Cómo (decisiones de quien construye):**
- La caja es un objeto de botín más (`type: 'crate'`, `contents: [...]`): viaja con LOOT_SPAWNED/sincronización
  inicial; no se recoge automático ni con PLAYER_PICKUP.
- Contenido y aplicación en `shared/crate.js` (puro, con pruebas): `buildDeathCrateContents(player)` y las etiquetas.
- Servidor: `C2S.CRATE_TAKE { lootId, index | 'all' }` → valida alcance, aplica, responde `S2C.CRATE_TAKEN`
  (contenido nuevo + inventario del jugador); si queda vacía se elimina como cualquier botín recogido.
- Un arma de la caja que ya tienes suma su munición a tu reserva en vez de perderse.
- Cliente: modelo `military_crate` (tools/import_meshy_prop.mjs), panel `client/js/ui/cratePanel.js` que suelta el
  puntero mientras está abierto y se cierra con E/Esc o al alejarse.
