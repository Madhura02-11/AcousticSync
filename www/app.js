const engine      = new AudioEngine();
const spectrogram = new SpectrogramDrawer(document.getElementById('spectrogramCanvas'));
const radar       = new RadarDrawer(document.getElementById('radarCanvas'));

const activeNodes = new Map();
let   isRunning   = false;
let   engineState = 'idle';
let   pingTimeoutId = null;
let   recalibrateId = null;
let   peerRefreshId = null;

// ---- Turn-taking state ----
let _lastHeardAt    = 0;   // when we last heard ANY frame from a peer
let _lastTransmitAt = 0;   // when we last sent anything
const LISTEN_AFTER_HEAR_MS = 450;
const LISTEN_AFTER_TX_MS   = 400;

const pendingAcks = new Map();
const ACK_TIMEOUT_MS = 4000;
const MAX_RETRIES = 2;
const MSG_REPEATS = 3;

let _lastHelloSent = 0;
const HELLO_MIN_INTERVAL_MS = 30000;

let _lastPingSentAt = 0;
const PING_ECHO_THROTTLE_MS = 1500;

const _seen = new Set();
const SEEN_LIMIT = 300;
function _isSeen(id) { return _seen.has(id); }
function _markSeen(id) {
  _seen.add(id);
  if (_seen.size > SEEN_LIMIT) _seen.delete(_seen.values().next().value);
}

const _outgoingQueue = [];
let   _queueRunning  = false;
let   _sosCounter    = 0;

HeroAnimation.init();

function _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ---- Polite turn-taking transmitter ----
// Waits if we just heard someone, or if we just transmitted.
// This is what makes the two phones automatically alternate.
async function _takeTurnThen(fn) {
  const now = Date.now();
  const sinceHeard = now - _lastHeardAt;
  if (sinceHeard < LISTEN_AFTER_HEAR_MS) {
    await _sleep(LISTEN_AFTER_HEAR_MS - sinceHeard + Math.random() * 200);
  }
  const sinceTx = Date.now() - _lastTransmitAt;
  if (sinceTx < LISTEN_AFTER_TX_MS) {
    await _sleep(LISTEN_AFTER_TX_MS - sinceTx);
  }
  _lastTransmitAt = Date.now();
  return fn();
}

UI.onRetry((text, bubble) => {
  if (!isRunning) return;
  if (bubble) bubble.remove();
  _outgoingQueue.push(text);
  _processQueue();
});

document.addEventListener('acousticsync:rerender', () => {
  UI.renderPeers(activeNodes);
});

(async function boot() {
  UI.init(engine.myDeviceId);
  radar.draw(activeNodes, false);
  await _loadHistory();

  _bindStartStop();
  _bindSend();
  _bindSOS();
  _bindSOSBannerClose();
  _bindFallbackToggle();
  _bindCharCounter();
  UI.bindSettingsModeToggle((goingAudible) => _switchMode(goingAudible));

  UI.startDashWave(null, 15000, 20500);
})();

async function _loadHistory() {
  try {
    const messages = await Storage.loadMessages(80);
    messages.forEach(m => {
      UI.addMessage({
        text: m.text,
        senderId: m.direction === 'out' ? 'FFFF' : m.senderId,
        direction: m.direction,
        status: m.status || 'delivered',
        timestamp: m.timestamp,
      });
      const sid = m.direction === 'out' ? engine.myDeviceId : m.senderId;
      _markSeen(`${sid}:${m.text}`);
    });
    const peers = await Storage.loadPeers();
    const now = Date.now();
    peers.forEach(p => {
      if (now - p.lastSeen < 120000) activeNodes.set(p.nodeId, { lastSeen: p.lastSeen, distance: 0.6, signalLevel: p.signalStrength || 0 });
    });
    if (activeNodes.size > 0) UI.renderPeers(activeNodes);
  } catch (err) { console.warn('History load failed:', err); }
}

// Heartbeat PING uses turn-taking. Every send waits for the channel.
async function _politePing(reason) {
  if (!isRunning) return;
  if (Date.now() - _lastPingSentAt < PING_ECHO_THROTTLE_MS) return;
  _lastPingSentAt = Date.now();
  try {
    await _takeTurnThen(() =>
      engine.transmitFrame('PING', reason || 'hb', null, false, 2)
    );
  } catch (_) {}
}

// Reply to a PING also uses turn-taking, but with a small head start
async function _replyPing(reason) {
  if (!isRunning) return;
  if (Date.now() - _lastPingSentAt < PING_ECHO_THROTTLE_MS) return;
  _lastPingSentAt = Date.now();
  // Random small delay so two phones don't reply in sync
  await _sleep(150 + Math.random() * 250);
  try {
    await _takeTurnThen(() =>
      engine.transmitFrame('PING', reason || 'rx', null, false, 2)
    );
  } catch (_) {}
}

function _bindStartStop() {
  const dashStopBtn = document.getElementById('dashStopBtn');
  const startBtn = document.getElementById('startBtn');
  async function handleClick() {
    if (engineState === 'idle') {
      engineState = 'starting';
      _syncStartButtons('Starting...');
      await _startEngine();
    } else if (engineState === 'running') {
      await _stopEngine();
    }
  }
  if (startBtn) startBtn.addEventListener('click', handleClick);
  if (dashStopBtn) dashStopBtn.addEventListener('click', handleClick);
}

function _syncStartButtons(text) {
  const s = document.getElementById('startBtn');
  if (s) s.textContent = text;
  const d = document.getElementById('dashStopBtn');
  if (d) d.textContent = text;
}

async function _startEngine() {
  UI.logActivity({ type: 'sys', text: 'Requesting microphone...' });
  try {
    await engine.init();
  } catch (err) {
    engineState = 'idle';
    _syncStartButtons('Retry');
    UI.logActivity({ type: 'sys', text: `Mic failed: ${err.message}` });
    return;
  }

  UI.showCalibration(true, 'Sampling ambient noise...');
  const cal = await engine.calibrateNoiseFloor(1500, p => UI.setCalibrationProgress(p));
  UI.showCalibration(false);

  engine.setFallbackMode(false);   // always start ultrasonic

  isRunning = true;
  engineState = 'running';
  UI.setEngineRunning(true, engine.myDeviceId);
  UI.updateDashboard({
    calibration: `Floor=${cal.noiseFloor}`,
    noiseFloor: cal.noiseFloor,
    engine: `Online (${engine.myDeviceId})`,
    mode: 'Ultrasonic',
    lastAction: 'Engine started',
  });
  UI.logActivity({ type: 'sys', text: `Calibrated — floor: ${cal.noiseFloor}` });
  UI.logActivity({ type: 'sys', text: 'Mode: ULTRASONIC (tap toggle for Audible)' });

  const fb = document.getElementById('fallbackToggle');
  if (fb) fb.textContent = 'ULTRASONIC';
  const sm = document.getElementById('settingsModeBtn');
  if (sm) sm.textContent = 'ULTRASONIC';

  spectrogram.draw(engine.analyser, engine.bandLow, engine.bandHigh);
  radar.draw(activeNodes, true);
  UI.startDashWave(engine.analyser, engine.bandLow, engine.bandHigh);

  engine.startListening(_handleFrame);
  engine.startActivityMeter(_handleActivity);

  // Discovery burst — sequential pings with turn-taking
  setTimeout(async () => { await _politePing('boot1'); }, 300);
  setTimeout(async () => { await _politePing('boot2'); }, 1800);
  setTimeout(async () => { await _politePing('boot3'); }, 3400);

  setTimeout(() => { _broadcastHello(true); }, 4200);

  _scheduleHeartbeat();

  peerRefreshId = setInterval(() => {
    UI.renderPeers(activeNodes);
    UI.updateDashboard({ peers: activeNodes.size });
  }, 1500);
}

async function _stopEngine() {
  if (engineState !== 'running') return;
  isRunning = false;
  engineState = 'idle';
  if (pingTimeoutId)  { clearTimeout(pingTimeoutId);   pingTimeoutId  = null; }
  if (recalibrateId)  { clearInterval(recalibrateId);  recalibrateId  = null; }
  if (peerRefreshId)  { clearInterval(peerRefreshId);  peerRefreshId  = null; }

  await engine.shutdown();

  activeNodes.clear();
  UI.renderPeers(activeNodes);
  UI.setEngineRunning(false);
  UI.updateDashboard({ engine: 'Offline', calibration: '—', mode: '—', peers: 0, lastAction: 'Engine stopped' });
  UI.logActivity({ type: 'sys', text: 'Engine stopped' });
  _syncStartButtons('Initialize Engine');
}

function _scheduleHeartbeat() {
  // 4-6 second heartbeat — well spaced to leave room for messages
  const delay = 4000 + Math.random() * 2000;
  pingTimeoutId = setTimeout(async () => {
    if (!isRunning) return;
    if (_queueRunning || pendingAcks.size > 0) { _scheduleHeartbeat(); return; }
    await _politePing('hb');
    _scheduleHeartbeat();
  }, delay);
}

let _lastActivity = 0;
function _handleActivity(peak, threshold) {
  const now = Date.now();
  if (now - _lastActivity < 300) return;
  _lastActivity = now;
  if (!isRunning) return;
  UI.updateDashboard({ signalLevel: peak });
}

function _bindSend() {
  const sendBtn = document.getElementById('sendBtn');
  const msgInput = document.getElementById('msgInput');
  function onSend() {
    const text = msgInput?.value.trim().slice(0, 90);
    if (!text || !isRunning) return;
    msgInput.value = '';
    msgInput.dispatchEvent(new Event('input'));
    _outgoingQueue.push(text);
    _processQueue();
  }
  if (sendBtn) sendBtn.addEventListener('click', onSend);
  if (msgInput) msgInput.addEventListener('keypress', e => { if (e.key === 'Enter') onSend(); });
}

async function _processQueue() {
  if (_queueRunning) return;
  _queueRunning = true;
  while (_outgoingQueue.length > 0) {
    const text = _outgoingQueue.shift();
    await _sendOne(text);
    if (_outgoingQueue.length > 0) {
      await _sleep(1200);
    }
  }
  _queueRunning = false;
}

async function _sendOne(text) {
  const bubble = UI.addMessage({ text, senderId: 'FFFF', direction: 'out', status: 'pending' });
  UI.logActivity({ type: 'msg', text: `You → ALL: ${text}` });

  const seq = engine.allocateSeq();

  UI.updateMessageStatus(bubble, 'transmitting');
  UI.setTransmitting(true, 'TX 1/2');
  HeroAnimation.setTransmitting(true);

  try {
    // User-initiated: transmit immediately, no waiting for turn
    _lastTransmitAt = Date.now();
    await engine.transmitFrameWithSeq('MSG', text, seq, null, true, MSG_REPEATS);
  } catch (err) { console.warn('transmit error:', err); }

  UI.setTransmitting(false);
  HeroAnimation.setTransmitting(false);

  UI.updateMessageStatus(bubble, 'sent');
  UI.logActivity({ type: 'msg', text: 'Sent — awaiting ACK' });

  let gotAck = await _waitForAck(seq, ACK_TIMEOUT_MS);

  if (!gotAck) {
    UI.setTransmitting(true, 'TX 2/2');
    HeroAnimation.setTransmitting(true);
    try {
      _lastTransmitAt = Date.now();
      await engine.transmitFrameWithSeq('MSG', text, seq, null, true, MSG_REPEATS);
    } catch (err) {}
    UI.setTransmitting(false);
    HeroAnimation.setTransmitting(false);
    gotAck = await _waitForAck(seq, ACK_TIMEOUT_MS);
  }

  if (gotAck) {
    UI.updateMessageStatus(bubble, 'delivered');
    UI.logActivity({ type: 'msg', text: 'Delivered ✓ (ACK)' });
  } else {
    UI.logActivity({ type: 'msg', text: 'Sent (no ACK received)' });
  }

  Storage.saveMessage({
    text,
    senderId: engine.myDeviceId,
    recipientId: 'FFFF',
    direction: 'out',
    status: gotAck ? 'delivered' : 'sent',
    seq
  });
}

function _waitForAck(seq, timeoutMs) {
  return new Promise(resolve => {
    const tid = setTimeout(() => { pendingAcks.delete(seq); resolve(false); }, timeoutMs);
    pendingAcks.set(seq, { resolve, timeoutId: tid });
  });
}
function _resolveAck(seq) {
  const p = pendingAcks.get(seq);
  if (!p) return;
  clearTimeout(p.timeoutId);
  p.resolve(true);
  pendingAcks.delete(seq);
}

function _bindCharCounter() {
  const msgInput = document.getElementById('msgInput');
  const cc = document.getElementById('charCounter');
  if (!msgInput || !cc) return;
  msgInput.addEventListener('input', () => {
    const len = msgInput.value.length;
    cc.textContent = `${len}/90`;
    cc.classList.remove('char-counter--warn', 'char-counter--danger');
    if (len >= 88) cc.classList.add('char-counter--danger');
    else if (len >= 70) cc.classList.add('char-counter--warn');
  });
}

function _bindFallbackToggle() {
  const btn = document.getElementById('fallbackToggle');
  if (btn) btn.addEventListener('click', () => _switchMode(!engine.useAudibleFallback));
}

async function _switchMode(goingAudible) {
  engine.setFallbackMode(goingAudible);
  const label = goingAudible ? 'Audible (1–8 kHz)' : 'Ultrasonic (15–20.5 kHz)';
  UI.updateDashboard({ mode: label });
  UI.logActivity({ type: 'sys', text: `Switched to ${goingAudible ? 'AUDIBLE' : 'ULTRASONIC'}` });

  const fb = document.getElementById('fallbackToggle');
  if (fb) fb.textContent = goingAudible ? 'AUDIBLE' : 'ULTRASONIC';
  const sm = document.getElementById('settingsModeBtn');
  if (sm) sm.textContent = goingAudible ? 'AUDIBLE' : 'ULTRASONIC';

  if (isRunning) {
    UI.showCalibration(true, 'Recalibrating...');
    const cal = await engine.calibrateNoiseFloor(1500, p => UI.setCalibrationProgress(p));
    UI.showCalibration(false);
    UI.updateDashboard({ calibration: `Floor=${cal.noiseFloor}`, noiseFloor: cal.noiseFloor });
  }
}

function _showSosConfirm(text, isSuccess) {
  let el = document.getElementById('sosConfirmToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'sosConfirmToast';
    el.style.cssText = 'position:fixed;bottom:40px;left:50%;transform:translateX(-50%);padding:14px 24px;border-radius:6px;font-family:monospace;font-size:0.85rem;letter-spacing:1px;z-index:99999;max-width:90vw;text-align:center;transition:opacity 0.3s;';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.style.border = isSuccess ? '1px solid #2ecc71' : '1px solid #e03c20';
  el.style.color = isSuccess ? '#2ecc71' : '#e03c20';
  el.style.background = isSuccess ? 'rgba(46,204,113,0.15)' : 'rgba(224,60,32,0.15)';
  el.style.opacity = '1';
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.style.opacity = '0'; }, 4500);
}

function _bindSOS() {
  const btn = document.getElementById('sosBtn');
  if (!btn) return;

  btn.addEventListener('click', async () => {
    if (!isRunning) {
      alert('Engine not running. Tap Initialize Engine first.');
      return;
    }

    _sosCounter++;
    const payload = `SOS-${_sosCounter}`;
    const seq = engine.allocateSeq();

    const bubble = UI.addMessage({
      text: '⚠ SOS SENT: Emergency — need assistance',
      senderId: 'FFFF',
      direction: 'out',
      status: 'transmitting',
      isSOS: true
    });

    UI.logActivity({ type: 'sos', text: `⚠ SOS sending (seq ${seq})` });

    let acked = false;
    const SOS_TRIES = 3;
    for (let i = 1; i <= SOS_TRIES; i++) {
      UI.setTransmitting(true, `SOS ${i}/${SOS_TRIES}`);
      HeroAnimation.setTransmitting(true);

      try {
        _lastTransmitAt = Date.now();
        await engine.transmitFrameWithSeq('SOS', payload, seq, null, true, 3);
      } catch (_) {}

      UI.setTransmitting(false);
      HeroAnimation.setTransmitting(false);

      if (i === 1) UI.updateMessageStatus(bubble, 'sent');

      const gotAck = await _waitForAck(seq, 4000);
      if (gotAck) { acked = true; break; }
    }

    if (acked) {
      UI.updateMessageStatus(bubble, 'delivered');
      _showSosConfirm('✓ SOS DELIVERED — a peer acknowledged', true);
      UI.logActivity({ type: 'sos', text: '✓ SOS acknowledged' });
    } else {
      UI.updateMessageStatus(bubble, 'sent');
      _showSosConfirm('⚠ SOS SENT — no ACK received', false);
      UI.logActivity({ type: 'sos', text: '⚠ SOS sent, no ACK' });
    }

    UI.incrementSOS();
    Storage.saveMessage({
      text: 'SOS: Emergency — need assistance',
      senderId: engine.myDeviceId,
      recipientId: 'FFFF',
      direction: 'out',
      status: acked ? 'delivered' : 'sent',
      seq
    });
  });
}

function _bindSOSBannerClose() {
  const btn = document.getElementById('sosBannerClose');
  const banner = document.getElementById('sosBanner');
  if (btn && banner) {
    btn.addEventListener('click', () => { banner.style.display = 'none'; });
  }
}

async function _broadcastHello(force = false) {
  if (!isRunning) return;
  const name = UI.getMyName();
  if (!name) return;
  if (!force && (Date.now() - _lastHelloSent) < HELLO_MIN_INTERVAL_MS) return;
  _lastHelloSent = Date.now();
  try {
    await _takeTurnThen(() =>
      engine.transmitFrame('HELLO', name, null, true, 2)
    );
  } catch (_) {}
}

function _maybeSendHello(peerId) {
  if (!isRunning || !peerId) return;
  if (!UI.getMyName()) return;
  if ((Date.now() - _lastHelloSent) < HELLO_MIN_INTERVAL_MS) return;
  _broadcastHello();
}

function _handleHello(parsed) {
  const name = String(parsed.payload || '').trim().slice(0, 24);
  if (!name) return;
  UI.setPeerName(parsed.sender, name);
  UI.logActivity({ type: 'peer', text: `Peer ${parsed.sender} → "${name}"` });
}

async function _handleFrame(parsed, rawText, peakLevel) {
  if (!parsed.valid) { console.warn('Bad frame:', parsed.reason); return; }
  if (parsed.sender === engine.myDeviceId) return;

  // CRITICAL: mark that we just heard someone. This tells our own
  // transmitter to wait its turn before speaking again.
  _lastHeardAt = Date.now();

  const wasNew = !activeNodes.has(parsed.sender);
  activeNodes.set(parsed.sender, {
    lastSeen: Date.now(),
    distance: 0.6,
    signalLevel: peakLevel || 100
  });
  Storage.savePeer(parsed.sender);

  if (wasNew) UI.logActivity({ type: 'peer', text: `Detected new peer: ${parsed.sender}` });
  UI.renderPeers(activeNodes);
  UI.updateDashboard({ peers: activeNodes.size });

  if (parsed.type === 'MSG' || parsed.type === 'SOS') {
    let originalSender = parsed.sender;
    let displayText = parsed.payload;
    let isRelay = false;

    const relayMatch = parsed.payload.match(/^@([0-9A-Fa-f]{4}):/);
    if (relayMatch) {
      originalSender = relayMatch[1].toUpperCase();
      displayText = parsed.payload.slice(relayMatch[0].length);
      isRelay = true;
    }

    if (originalSender === engine.myDeviceId) return;

    const dedupKey = `${originalSender}:${displayText}`;
    const alreadySeen = _isSeen(dedupKey);

    if (!alreadySeen) {
      _markSeen(dedupKey);

      UI.addMessage({
        text: parsed.type === 'SOS' ? '⚠ EMERGENCY — need assistance' : displayText,
        senderId: originalSender,
        direction: 'in',
        status: 'received',
        isSOS: parsed.type === 'SOS'
      });

      UI.notifyIncoming();

      if (parsed.type === 'SOS') {
        const banner = document.getElementById('sosBanner');
        const bannerText = document.getElementById('sosBannerText');
        if (banner && bannerText) {
          bannerText.textContent = `⚠ SOS from ${originalSender} — Emergency`;
          banner.style.display = 'flex';
        }
        try { if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 200]); } catch (_) {}
      }

      UI.logActivity({
        type: parsed.type === 'SOS' ? 'sos' : 'msg',
        text: `${parsed.type === 'SOS' ? '⚠ SOS' : 'Message'} from ${originalSender}${isRelay ? ` (via ${parsed.sender})` : ''}: ${displayText}`
      });

      Storage.saveMessage({
        text: displayText,
        senderId: originalSender,
        recipientId: engine.myDeviceId,
        direction: 'in',
        status: 'received',
        seq: parsed.seq
      });
    }

    // ACK — wait for our turn, then send
    const ackPayload = `${originalSender}:${parsed.seq}`;
    setTimeout(async () => {
      try {
        await _takeTurnThen(() =>
          engine.transmitFrameWithSeq('ACK', ackPayload, engine.allocateSeq(), null, true, 2)
        );
      } catch (_) {}
    }, 250);

    if (parsed.type === 'SOS') {
      setTimeout(() => {
        try {
          const relayPayload = `@${originalSender}:${displayText}`;
          engine.transmitFrame('SOS', relayPayload, null, true, 1);
          UI.incrementRelay();
          UI.logActivity({ type: 'sys', text: `Relayed SOS from ${originalSender}` });
        } catch (_) {}
      }, 3000);
    }

    _maybeSendHello(originalSender);

  } else if (parsed.type === 'PING') {
    _replyPing('rx');
    _maybeSendHello(parsed.sender);

  } else if (parsed.type === 'ACK') {
    const raw = String(parsed.payload);
    const m = raw.match(/^([0-9A-Fa-f]{4}):(\d+)$/);
    if (m) {
      const target = m[1].toUpperCase();
      const seq = parseInt(m[2], 10);
      if (target === engine.myDeviceId && !Number.isNaN(seq)) {
        _resolveAck(seq);
      }
    } else {
      const seq = parseInt(raw, 10);
      if (!Number.isNaN(seq)) _resolveAck(seq);
    }

  } else if (parsed.type === 'HELLO') {
    _handleHello(parsed);
  }
}