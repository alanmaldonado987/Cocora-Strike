// client/js/ui/lobby.js
// Sala de espera LAN (lista de jugadores, bots, avión, cuenta regresiva), controles del lobby y pantalla final.

import { AVATAR_COLORS } from '../player/avatar.js';
import { escapeHtml } from './elements.js';

/**
 * @param {object} deps
 * @param {object} deps.ui elementos de queryUiElements()
 * @param {() => string|null} deps.getSelfId id de socket propio (para marcar "TÚ")
 */
export function createLobby({ ui, getSelfId }) {
  let hostId = null;
  let hostName = '';
  let lastLobbyState = null;
  const isSelfHost = () => Boolean(hostId) && hostId === getSelfId();

  /**
   * Solo el anfitrión (primer humano de la sala) inicia y configura la partida. El servidor lo exige de todos
   * modos; aquí se desactivan los controles y se explica a los demás que esperen.
   */
  function applyHostControls() {
    const host = isSelfHost();
    for (const el of [ui.btnStartSolo, ui.btnStartPractice, ui.btnStartMatch, ui.btnAddBot, ui.btnClearBots, ui.botDifficultySelect, ui.botCountSelect, ui.aircraftTypeSelect]) {
      if (!el) continue;
      el.disabled = !host;
      el.title = host ? el.title.replace(/ \(solo el anfitrión\)$/, '') : `${el.title.replace(/ \(solo el anfitrión\)$/, '')} (solo el anfitrión)`;
    }
    if (ui.hostHint) {
      ui.hostHint.classList.toggle('hidden', host || !hostId);
      ui.hostHint.textContent = `👑 Anfitrión: ${hostName}. Solo el anfitrión puede iniciar y configurar la partida.`;
    }
    if (ui.btnBackLobby) {
      ui.btnBackLobby.disabled = !host;
      ui.btnBackLobby.textContent = host ? ui.btnBackLobby.dataset.hostText || ui.btnBackLobby.textContent : '⏳ El anfitrión volverá al lobby (o en 30 s)';
    }
  }

  /** Banner con la URL LAN para que otros equipos de la red se unan. */
  function showNetworkInfo(info) {
    if (ui.lanBanner && info.lanUrls && info.lanUrls.length > 0) {
      ui.lanBanner.textContent = `🌐 LAN: ${info.lanUrls[0]}`;
      ui.lanBanner.title = 'Comparte esta dirección con quienes estén en tu red Wi-Fi para jugar juntos';
      ui.lanBanner.classList.remove('hidden');
    }
  }

  /** Ya dentro de la sala (el lobby principal se muestra desde el arranque; esto marca que hay conexión). */
  function showWaitingRoom() {
    ui.lobbyScreen.classList.add('is-online');
  }

  /** Refleja el estado del lobby enviado por el servidor. */
  function renderLobbyState(data) {
    lastLobbyState = data;
    ui.lobbyCount.textContent = String(data.players.length);
    hostId = data.hostId || null;
    hostName = data.players.find((p) => p.id === hostId)?.name || '';
    if (ui.btnBackLobby && !ui.btnBackLobby.dataset.hostText) ui.btnBackLobby.dataset.hostText = ui.btnBackLobby.textContent;
    applyHostControls();

    if (ui.botDifficultySelect && data.botDifficulty) {
      ui.botDifficultySelect.value = data.botDifficulty;
    }
    if (ui.botCountSelect && typeof data.botCount === 'number') {
      const optExists = Array.from(ui.botCountSelect.options).some(
        (o) => Number(o.value) === data.botCount
      );
      if (optExists) ui.botCountSelect.value = String(data.botCount);
    }
    if (ui.aircraftTypeSelect && data.aircraftType) {
      ui.aircraftTypeSelect.value = data.aircraftType;
    }

    if (data.countdown != null) {
      ui.lobbyCountdown.textContent = `⏱️ Despegue automático en ${data.countdown}s...`;
    } else {
      ui.lobbyCountdown.textContent =
        !isSelfHost()
          ? `Esperando a que el anfitrión (${hostName || '...'}) inicie la partida. Mientras tanto, visita la Armería.`
          : data.players.length >= 2
          ? '¡Sala lista! Inicia la partida o espera más jugadores en tu red Wi-Fi / LAN.'
          : 'Elige la cantidad de Bots IA o comparte la dirección LAN para jugar con amigos.';
    }

    ui.lobbyPlayersList.innerHTML = '';
    for (const p of data.players) {
      const li = document.createElement('li');
      li.className = 'player-chip';
      const dotColor = AVATAR_COLORS[p.colorIdx % AVATAR_COLORS.length];
      li.innerHTML = `
        <span class="chip-dot" style="background:${dotColor}"></span>
        <span>${escapeHtml(p.name)}</span>
        <span class="chip-tag">${p.isBot ? 'BOT IA' : p.id === getSelfId() ? 'TÚ' : 'LAN'}${p.id === hostId ? ' 👑' : ''}</span>
      `;
      ui.lobbyPlayersList.appendChild(li);
    }
  }

  /** Título, campeón y ranking de la pantalla final. */
  function renderGameOver(data, iWon) {
    ui.gameoverTitle.textContent = iWon
      ? '🏆 ¡VICTORIA MAGISTRAL EN EL COCORA!'
      : '🌄 PARTIDA FINALIZADA';
    ui.gameoverWinner.textContent = `Campeón: ${data.winnerName} (${data.winnerKills} bajas)`;

    ui.gameoverRanking.innerHTML = '';
    for (const row of data.ranking || []) {
      const tr = document.createElement('tr');
      if (row.id === getSelfId()) tr.style.background = 'rgba(34, 197, 94, 0.18)';
      tr.innerHTML = `
        <td><strong>#${escapeHtml(row.placement)}</strong></td>
        <td>${escapeHtml(row.name)} ${row.id === getSelfId() ? '(Tú)' : ''}</td>
        <td>${row.isBot ? '🤖 Bot IA' : '🧑 Jugador'}</td>
        <td><strong>${escapeHtml(row.kills)}</strong></td>
      `;
      ui.gameoverRanking.appendChild(tr);
    }

    applyHostControls();
    ui.gameoverScreen.classList.remove('hidden');
  }

  /**
   * Conecta botones y selectores del lobby con la red y el audio.
   * @param {object} deps
   * @param {object} deps.audio SoundEngine (se inicializa con el primer gesto del usuario)
   * @param {object} deps.net NetworkManager
   * @param {(nickname: string) => void} deps.onNickname recibe el apodo elegido
   * @param {{ open: () => void }} [deps.armory] armería (apariencia de armas)
   */
  function bindControls({ audio, net, onNickname, armory }) {
    ui.btnArmory?.addEventListener('click', () => {
      audio.init();
      armory?.open();
    });
    // Entrar a la sala (al arrancar) o cambiar de apodo (volver a entrar con el nuevo: el servidor reemplaza la
    // ficha del mismo jugador). Sin apodo se inventa uno de arriero.
    let joinedAs = null;
    function submitJoinLobby({ silent = false } = {}) {
      if (!silent) audio.init();
      const raw = ui.nicknameInput.value.trim();
      const myNickname = raw || `Arriero_${Math.floor(100 + Math.random() * 899)}`;
      ui.nicknameInput.value = myNickname;
      if (myNickname === joinedAs) return;
      joinedAs = myNickname;
      onNickname(myNickname);
      net.joinLobby(myNickname);
    }
    autoJoin = (savedName) => {
      ui.nicknameInput.value = savedName || '';
      submitJoinLobby({ silent: true });
    };

    ui.btnJoin.addEventListener('click', () => {
      submitJoinLobby();
      ui.nicknameInput.blur();
    });
    ui.nicknameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        submitJoinLobby();
        ui.nicknameInput.blur();
      } else if (e.key === 'Escape') {
        ui.nicknameInput.value = joinedAs || '';
        ui.nicknameInput.blur();
      }
    });
    ui.nicknameInput.addEventListener('blur', () => {
      if (ui.nicknameInput.value.trim() && ui.nicknameInput.value.trim() !== joinedAs) submitJoinLobby();
    });

    function sendBotConfigFromSelectors() {
      audio.init();
      const botDifficulty = ui.botDifficultySelect?.value || 'easy';
      const botCount = Number(ui.botCountSelect?.value ?? 6);
      const aircraftType = ui.aircraftTypeSelect?.value || 'auto';
      net.configureBots({ botDifficulty, botCount, aircraftType });
    }

    ui.botDifficultySelect?.addEventListener('change', sendBotConfigFromSelectors);
    ui.botCountSelect?.addEventListener('change', sendBotConfigFromSelectors);
    ui.aircraftTypeSelect?.addEventListener('change', sendBotConfigFromSelectors);

    ui.btnAddBot.addEventListener('click', () => {
      audio.init();
      net.addBot();
    });

    ui.btnClearBots.addEventListener('click', () => {
      audio.init();
      if (ui.botCountSelect) ui.botCountSelect.value = '0';
      net.clearBots();
    });

    ui.btnStartSolo.addEventListener('click', () => {
      audio.init();
      const botDifficulty = ui.botDifficultySelect?.value || 'easy';
      const selectedBots = Math.max(1, Number(ui.botCountSelect?.value || 6));
      const aircraftType = ui.aircraftTypeSelect?.value || 'auto';
      net.startGame({ autoFillBots: true, botCount: selectedBots, botDifficulty, aircraftType });
    });

    ui.btnStartPractice?.addEventListener('click', () => {
      audio.init();
      const aircraftType = ui.aircraftTypeSelect?.value || 'auto';
      net.startGame({ practice: true, botCount: 0, aircraftType });
    });

    ui.btnStartMatch.addEventListener('click', () => {
      audio.init();
      const botDifficulty = ui.botDifficultySelect?.value || 'easy';
      const botCount = Number(ui.botCountSelect?.value ?? 6);
      const aircraftType = ui.aircraftTypeSelect?.value || 'auto';
      net.startGame({ autoFillBots: false, botCount, botDifficulty, aircraftType });
    });

    ui.btnBackLobby.addEventListener('click', () => {
      audio.init();
      net.resetLobby();
    });

    function handleToggleMute() {
      const muted = audio.toggleMute();
      ui.btnMute.textContent = muted ? '🔇 Silenciado' : '🔊 Audio ON';
    }

    ui.btnMute.addEventListener('click', handleToggleMute);
    window.addEventListener('keydown', (e) => {
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'SELECT') return;
      if (e.code === 'KeyM') handleToggleMute();
    });
  }

  // El servidor reparte el estado del lobby ANTES de confirmar al jugador su id (lobby_joined): al recibirlo hay que
  // volver a evaluar si es el anfitrión; si no, un anfitrión solo en la sala veía sus controles desactivados.
  // Se redibuja el último estado completo (no solo los controles) para que también la ficha propia diga «TÚ» en vez
  // de «LAN» y el texto de la sala sea el del anfitrión, que antes quedaban mal hasta que entraba otro humano.
  let autoJoin = () => {};
  function refreshHostControls() {
    if (lastLobbyState) renderLobbyState(lastLobbyState);
    else applyHostControls();
  }

  return {
    showNetworkInfo,
    showWaitingRoom,
    renderLobbyState,
    renderGameOver,
    bindControls,
    refreshHostControls,
    /** ¿Este jugador es el anfitrión? (solo él puede terminar la partida para todos) */
    isHost: () => isSelfHost(),
    /** Entra a la sala con el apodo guardado (o uno inventado) sin esperar a que el jugador lo escriba. */
    autoJoin: (savedName) => autoJoin(savedName)
  };
}
