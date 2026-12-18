const UI = (() => {

  let _currentSection = 'home';
  let _isEngineRunning = false;
  let _activeChatTarget = 'FFFF';
  let _myPeerId = '----';
  let _activityFilter = 'all';
  let _profileStats = { sent: 0, received: 0, peers: 0, sos: 0, relayed: 0 };
  let _unreadCount = 0;
  let _retryCallback = null;
  let _copyToastTimer = null;

  const _activityEvents = [];

  let $navLinks, $navDot, $navPeerId, $hamburger, $navChatLink, $navBadge;
  let $sections = {};

  const _nicknames = _loadNicknames();
  const _receivedNames = {};
  const _drafts = _loadDrafts();

  function _loadNicknames() {
    try { const raw = localStorage.getItem('acousticsync_nicknames'); return raw ? JSON.parse(raw) : {}; } catch (_) { return {}; }
  }
  function _saveNicknames() {
    try { localStorage.setItem('acousticsync_nicknames', JSON.stringify(_nicknames)); } catch (_) {}
  }
  function _loadDrafts() {
    try { const raw = localStorage.getItem('acousticsync_drafts'); return raw ? JSON.parse(raw) : {}; } catch (_) { return {}; }
  }
  function _saveDrafts() {
    try { localStorage.setItem('acousticsync_drafts', JSON.stringify(_drafts)); } catch (_) {}
  }
  function _nicknameFor(id) { return _nicknames[id] || null; }
  function _displayNameFor(id) {
    if (id === 'FFFF') return 'ALL PEERS';
    return _nicknames[id] || _receivedNames[id] || id;
  }
  function _hasDisplayName(id) { return !!(id !== 'FFFF' && (_nicknames[id] || _receivedNames[id])); }
  function _timeAgo(ts) {
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 5) return 'now';
    if (s < 60) return `${s}s ago`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m ago`;
    return `${Math.floor(m / 60)}h ago`;
  }

  function init(myPeerId) {
    _myPeerId = myPeerId || '----';
    $navLinks    = document.getElementById('navLinks');
    $navDot      = document.getElementById('navDot');
    $navPeerId   = document.getElementById('navPeerId');
    $hamburger   = document.getElementById('navHamburger');
    $navChatLink = document.querySelector('.nav-link[data-section="chat"]');

    ['home', 'network', 'chat', 'activity', 'profile', 'settings'].forEach(id => {
      $sections[id] = document.getElementById(`section-${id}`);
    });
    $sections['home-dash'] = document.getElementById('section-home-dash');

    _installUnreadBadge();
    _bindNav();
    _bindGotoButtons();
    _bindActivityFilters();
    _bindChatPeerList();
    _bindQuickPhrases();
    _bindDraftSave();
    _bindCopyToastHost();
    _bindProfileNameInput();

    navigateTo('home');
    setMyPeerId(_myPeerId);
  }

  function _installUnreadBadge() {
    if (!$navChatLink || $navBadge) return;
    $navBadge = document.createElement('span');
    $navBadge.className = 'nav-badge';
    $navBadge.style.display = 'none';
    $navChatLink.appendChild($navBadge);
  }

  function _bindNav() {
    document.querySelectorAll('.nav-link[data-section]').forEach(link => {
      link.addEventListener('click', e => {
        e.preventDefault();
        navigateTo(link.dataset.section);
        if ($navLinks) $navLinks.classList.remove('open');
        if ($hamburger) $hamburger.classList.remove('open');
      });
    });
    if ($hamburger) {
      $hamburger.addEventListener('click', () => {
        $hamburger.classList.toggle('open');
        if ($navLinks) $navLinks.classList.toggle('open');
      });
    }
  }

  function _bindGotoButtons() {
    document.querySelectorAll('[data-goto]').forEach(btn => {
      btn.addEventListener('click', e => { e.preventDefault(); navigateTo(btn.dataset.goto); });
    });
  }

  function navigateTo(section) {
    _currentSection = section;
    document.querySelectorAll('.nav-link[data-section]').forEach(link => {
      link.classList.toggle('active', link.dataset.section === section);
    });
    Object.values($sections).forEach(el => { if (el) el.classList.add('hidden'); });

    const heroCanvas = document.getElementById('heroCanvas');
    const isHero = section === 'home' && !_isEngineRunning;
    if (heroCanvas) heroCanvas.style.display = isHero ? 'block' : 'none';

    if (section === 'chat') { clearUnread(); _restoreDraft(_activeChatTarget); }

    if (section === 'home') {
      if (_isEngineRunning) {
        if ($sections['home-dash']) $sections['home-dash'].classList.remove('hidden');
      } else {
        if ($sections['home']) $sections['home'].classList.remove('hidden');
      }
    } else {
      const el = $sections[section];
      if (el) {
        el.classList.remove('hidden');
        el.style.animation = 'none';
        requestAnimationFrame(() => { el.style.animation = ''; });
        if (section === 'chat') {
          const messages = document.getElementById('chatMessages');
          if (messages) requestAnimationFrame(() => { messages.scrollTop = messages.scrollHeight; });
        }
      }
    }
  }

  function _bindProfileNameInput() {
    const input = document.getElementById('myNameInput');
    if (!input) return;
    input.value = getMyName();
    input.addEventListener('input', () => {
      const v = input.value.trim().slice(0, 20);
      try { localStorage.setItem('acousticsync_my_name', v); } catch (_) {}
    });
  }

  function getMyName() { try { return localStorage.getItem('acousticsync_my_name') || ''; } catch (_) { return ''; } }
  function setMyName(name) {
    const v = String(name || '').slice(0, 20);
    try { localStorage.setItem('acousticsync_my_name', v); } catch (_) {}
    const input = document.getElementById('myNameInput');
    if (input && input.value !== v) input.value = v;
  }
  function setPeerName(peerId, name) {
    if (!peerId || !name) return;
    _receivedNames[peerId] = String(name).slice(0, 24);
    document.dispatchEvent(new CustomEvent('acousticsync:rerender'));
  }

  function _bindQuickPhrases() {
    const bar = document.getElementById('quickPhrases');
    if (!bar) return;
    bar.addEventListener('click', e => {
      const btn = e.target.closest('.quick-phrase-btn');
      if (!btn) return;
      const input = document.getElementById('msgInput');
      if (!input || input.disabled) return;
      input.value = btn.dataset.phrase || btn.textContent;
      input.dispatchEvent(new Event('input'));
      input.focus();
    });
  }

  function _bindDraftSave() {
    const input = document.getElementById('msgInput');
    if (!input) return;
    input.addEventListener('input', () => {
      const text = input.value;
      if (text) _drafts[_activeChatTarget] = text;
      else delete _drafts[_activeChatTarget];
      _saveDrafts();
    });
  }

  function _restoreDraft(target) {
    const input = document.getElementById('msgInput');
    if (!input) return;
    const draft = _drafts[target] || '';
    input.value = draft;
    input.dispatchEvent(new Event('input'));
  }

  function _bindCopyToastHost() {
    if (document.getElementById('copyToast')) return;
    const t = document.createElement('div');
    t.id = 'copyToast';
    t.className = 'copy-toast';
    t.textContent = 'COPIED';
    document.body.appendChild(t);
  }

  function _showCopyToast() {
    const t = document.getElementById('copyToast');
    if (!t) return;
    t.classList.add('show');
    clearTimeout(_copyToastTimer);
    _copyToastTimer = setTimeout(() => t.classList.remove('show'), 1200);
  }

  function _copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(_showCopyToast).catch(() => _legacyCopy(text));
      } else _legacyCopy(text);
    } catch (_) { _legacyCopy(text); }
  }

  function _legacyCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      _showCopyToast();
    } catch (_) {}
  }

  function setEngineRunning(running, myPeerId) {
    _isEngineRunning = running;
    if (myPeerId) { _myPeerId = myPeerId; setMyPeerId(myPeerId); }
    if ($navDot) $navDot.classList.toggle('active', running);

    const startBtn = document.getElementById('startBtn');
    if (startBtn) startBtn.textContent = running ? 'Stop Engine' : 'Initialize Engine';
    const dashStopBtn = document.getElementById('dashStopBtn');
    if (dashStopBtn) dashStopBtn.textContent = running ? 'Stop Engine' : 'Initialize Engine';

    ['msgInput', 'sendBtn', 'sosBtn'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = !running;
    });

    _updateChip('chipEngineVal', running ? 'ONLINE' : 'OFFLINE');
    if (!running) {
      _updateChip('chipPeers', '0');
      _updateChip('chipMode', '—');
      _updateChip('chipSignal', '—');
    }
    const dashStatusText = document.getElementById('dashStatusText');
    if (dashStatusText) dashStatusText.textContent = running ? 'ACTIVE' : 'OFFLINE';

    if (running && _currentSection === 'home') setTimeout(() => navigateTo('home'), 400);
  }

  function setMyPeerId(id) {
    _myPeerId = id || '----';
    if ($navPeerId) $navPeerId.textContent = id;
    const dashMyId = document.getElementById('dashMyId');
    if (dashMyId) dashMyId.textContent = id;
    const profileId = document.getElementById('profileId');
    if (profileId) profileId.textContent = id;
    _renderProfileAvatar(id);
  }

  function updateDashboard({ engine, calibration, mode, peers, lastAction, noiseFloor, signalLevel } = {}) {
    if (engine !== undefined) {
      const el = document.getElementById('dashStatusText');
      if (el) el.textContent = engine.toUpperCase();
      _updateChip('chipEngineVal', engine.toUpperCase());
    }
    if (calibration !== undefined) { const el = document.getElementById('metaCalib'); if (el) el.textContent = calibration; }
    if (mode !== undefined) {
      _updateChip('chipMode', mode.toUpperCase());
      const modeBtn = document.getElementById('fallbackToggle');
      if (modeBtn) modeBtn.textContent = mode.includes('udible') ? 'AUDIBLE' : 'ULTRASONIC';
      const settingsMode = document.getElementById('settingsModeBtn');
      if (settingsMode) settingsMode.textContent = mode.includes('udible') ? 'AUDIBLE' : 'ULTRASONIC';
    }
    if (peers !== undefined) _updateChip('chipPeers', String(peers));
    if (lastAction !== undefined) { const el = document.getElementById('metaLastAction'); if (el) el.textContent = lastAction; }
    if (noiseFloor !== undefined) {
      const el = document.getElementById('metaFloor');
      if (el) el.textContent = noiseFloor;
      const noiseBar = document.getElementById('noiseBar');
      if (noiseBar) noiseBar.style.width = `${Math.min(100, (noiseFloor / 255) * 100)}%`;
      const noiseVal = document.getElementById('noiseVal');
      if (noiseVal) noiseVal.textContent = noiseFloor;
    }
    if (signalLevel !== undefined) {
      _updateChip('chipSignal', String(signalLevel));
      const signalBar = document.getElementById('signalBar');
      if (signalBar) signalBar.style.width = `${Math.min(100, (signalLevel / 255) * 100)}%`;
      const signalVal = document.getElementById('signalVal');
      if (signalVal) signalVal.textContent = signalLevel;
    }
  }

  function _updateChip(id, value) { const el = document.getElementById(id); if (el) el.textContent = value; }

  function showCalibration(show, label) {
    const overlay = document.getElementById('calibrateOverlay');
    const fill = document.getElementById('calibrateFill');
    const lbl = document.getElementById('calibrateLabel');
    if (overlay) overlay.style.display = show ? 'flex' : 'none';
    if (lbl && label) lbl.textContent = label;
    if (fill && !show) fill.style.width = '0%';
  }

  function setCalibrationProgress(progress) {
    const fill = document.getElementById('calibrateFill');
    if (fill) fill.style.width = `${Math.round(progress * 100)}%`;
  }

  function renderPeers(activeNodes) {
    if (!activeNodes) return;
    const live = [...activeNodes.entries()];
    const count = live.length;

    ['radarPeerCount', 'peerCountBadge', 'chatPeerCount'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = id === 'radarPeerCount' ? `${count} PEER${count !== 1 ? 'S' : ''}` : String(count);
    });

    _updateChip('chipPeers', String(count));
    _renderDashPeerGrid(live);
    _renderNetworkPeerList(live);
    _renderChatPeerList(live);

    if (live.length > _profileStats.peers) { _profileStats.peers = live.length; _renderProfileStats(); }
  }

  function _signalBars(level) {
    if (level > 150) return 3;
    if (level > 80) return 2;
    if (level > 30) return 1;
    return 0;
  }

  function _barsHTML(level, cls = 'peer-node-bar') {
    const filled = _signalBars(level);
    return `<div class="peer-node-bars">
      <div class="${cls}${filled >= 1 ? ' lit' : ''}"></div>
      <div class="${cls}${filled >= 2 ? ' lit' : ''}"></div>
      <div class="${cls}${filled >= 3 ? ' lit' : ''}"></div>
    </div>`;
  }

  function _renderDashPeerGrid(live) {
    const grid = document.getElementById('dashPeerGrid');
    if (!grid) return;
    if (live.length === 0) { grid.innerHTML = '<div class="empty-state">No peers detected</div>'; return; }
    grid.innerHTML = live.map(([id, node]) => {
      const name = _displayNameFor(id);
      const sub = _hasDisplayName(id) ? `${id} · ${_timeAgo(node.lastSeen)}` : _timeAgo(node.lastSeen);
      return `<div class="peer-node">
        <div class="peer-node-dot"></div>
        <div class="peer-node-info">
          <div class="peer-node-id peer-list-name">${_escHtml(name)}</div>
          <div class="peer-list-sub">${sub}</div>
        </div>
        <div class="peer-node-signal">${node.signalLevel || 0}</div>
        ${_barsHTML(node.signalLevel || 0)}
      </div>`;
    }).join('');
  }

  function _renderNetworkPeerList(live) {
    const list = document.getElementById('networkPeerList');
    if (!list) return;
    if (live.length === 0) { list.innerHTML = '<div class="empty-state">No peers in range</div>'; return; }
    const now = Date.now();
    list.innerHTML = live.map(([id, node]) => {
      const stale = (now - node.lastSeen) > 10000;
      const name = _displayNameFor(id);
      const hasName = _hasDisplayName(id);
      const sub = hasName ? `${id} · ${_timeAgo(node.lastSeen)}` : _timeAgo(node.lastSeen);
      return `<div class="peer-list-item">
        <div class="peer-list-dot${stale ? ' peer-list-dot--stale' : ''}"></div>
        <div class="peer-list-info">
          <div class="peer-list-name">${_escHtml(name)}</div>
          <div class="peer-list-sub">${sub}</div>
        </div>
        <div class="peer-list-signal">${node.signalLevel || 0}</div>
        ${_barsHTML(node.signalLevel || 0, 'peer-list-bar')}
        <button class="peer-rename-btn" data-peer-id="${id}" title="Rename">✎</button>
      </div>`;
    }).join('');
    list.querySelectorAll('.peer-rename-btn').forEach(btn => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); _promptRename(btn.dataset.peerId); });
    });
  }

  function _promptRename(peerId) {
    const current = _nicknames[peerId] || _receivedNames[peerId] || '';
    const next = window.prompt(`Rename peer ${peerId}:\n(leave blank to use peer's own name)`, current);
    if (next === null) return;
    const trimmed = next.trim().slice(0, 24);
    if (trimmed) _nicknames[peerId] = trimmed;
    else delete _nicknames[peerId];
    _saveNicknames();
    logActivity({ type: 'sys', text: trimmed ? `Renamed ${peerId} → ${trimmed}` : `Cleared local name for ${peerId}` });
    document.dispatchEvent(new CustomEvent('acousticsync:rerender'));
  }

  function _renderChatPeerList(live) {
    const list = document.getElementById('chatPeerList');
    if (!list) return;
    const now = Date.now();
    const STALE_MS = 90000;
    const fresh = live.filter(([_, node]) => (now - node.lastSeen) < STALE_MS);

    if (_activeChatTarget !== 'FFFF' && !fresh.some(([id]) => id === _activeChatTarget)) {
      _activeChatTarget = 'FFFF';
    }

    const allItemHTML = `<div class="chat-peer-item chat-peer-item--all${_activeChatTarget === 'FFFF' ? ' active' : ''}" data-peer="FFFF">
      <div class="chat-peer-avatar chat-peer-avatar--all">ALL</div>
      <div class="chat-peer-info">
        <div class="chat-peer-name">ALL PEERS</div>
        <div class="chat-peer-sub">Broadcast channel</div>
      </div>
    </div>`;

    const peerItems = fresh.map(([id, node]) => {
      const name = _displayNameFor(id);
      const sub = _hasDisplayName(id) ? `${id} · ${_timeAgo(node.lastSeen)}` : `Signal: ${node.signalLevel || 0}`;
      return `<div class="chat-peer-item${_activeChatTarget === id ? ' active' : ''}" data-peer="${id}">
        <div class="chat-peer-avatar">${id.slice(0,2)}</div>
        <div class="chat-peer-info">
          <div class="chat-peer-name">${_escHtml(name)}</div>
          <div class="chat-peer-sub">${sub}</div>
        </div>
      </div>`;
    }).join('');

    list.innerHTML = allItemHTML + peerItems;

    list.querySelectorAll('.chat-peer-item').forEach(item => {
      item.addEventListener('click', () => {
        _activeChatTarget = item.dataset.peer;
        list.querySelectorAll('.chat-peer-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');
        _updateChatHeader(item.dataset.peer, live);
        _restoreDraft(item.dataset.peer);
      });
    });
  }

  function _updateChatHeader(target, live) {
    const name = document.getElementById('chatHeaderName');
    const sub = document.getElementById('chatHeaderSub');
    if (target === 'FFFF') {
      if (name) name.textContent = 'ALL PEERS';
      if (sub) sub.textContent = 'Broadcast · Open air';
    } else {
      if (name) name.textContent = _displayNameFor(target);
      const node = live ? live.find(([id]) => id === target) : null;
      if (sub) {
        if (_hasDisplayName(target)) {
          sub.textContent = `${target} · Signal: ${node ? (node[1].signalLevel || 0) : '—'}`;
        } else {
          sub.textContent = node ? `Signal: ${node[1].signalLevel || 0}` : 'Peer';
        }
      }
    }
  }

  function _bindChatPeerList() {
    const allItem = document.querySelector('.chat-peer-item[data-peer="FFFF"]');
    if (allItem) {
      allItem.addEventListener('click', () => {
        _activeChatTarget = 'FFFF';
        document.querySelectorAll('.chat-peer-item').forEach(i => i.classList.remove('active'));
        allItem.classList.add('active');
        _updateChatHeader('FFFF', null);
        _restoreDraft('FFFF');
      });
    }
  }

  function addMessage({ text, senderId, direction, status, timestamp, isSOS }) {
    const messages = document.getElementById('chatMessages');
    if (!messages) return null;

    const empty = messages.querySelector('.chat-empty-state');
    if (empty) empty.remove();

    const div = document.createElement('div');
    const time = _formatTime(timestamp || Date.now());

    if (direction === 'out') {
      div.className = 'msg-bubble msg-bubble--out' + (isSOS ? ' msg-bubble--sos' : '');
      div.innerHTML = `
        <div class="msg-sender">YOU → ${senderId === 'FFFF' ? 'ALL' : _escHtml(_displayNameFor(senderId))}</div>
        <div class="msg-text">${_escHtml(text)}</div>
        <div class="msg-meta">
          <span class="msg-time">${time}</span>
          <span class="msg-status ${_statusClass(status)}" data-status-el="true">${_statusText(status)}</span>
        </div>`;
    } else {
      div.className = 'msg-bubble msg-bubble--in' + (isSOS ? ' msg-bubble--sos' : '');
      div.innerHTML = `
        <div class="msg-sender">${isSOS ? '⚠ SOS · ' : ''}${_escHtml(_displayNameFor(senderId))}</div>
        <div class="msg-text">${_escHtml(text)}</div>
        <div class="msg-meta"><span class="msg-time">${time}</span></div>`;
    }

    div.dataset.msgText = text;
    div.querySelector('.msg-text').addEventListener('click', () => _copyText(text));

    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
    _addRecentMessage({ text, senderId, direction });

    if (direction === 'out') _profileStats.sent++;
    else if (direction === 'in') _profileStats.received++;
    _renderProfileStats();

    return div;
  }

  function attachRetry(bubble, text) {
    if (!bubble) return;
    if (bubble.querySelector('.msg-retry-btn')) return;
    const btn = document.createElement('button');
    btn.className = 'msg-retry-btn';
    btn.textContent = 'RETRY';
    btn.addEventListener('click', (e) => { e.stopPropagation(); if (_retryCallback) _retryCallback(text, bubble); });
    bubble.appendChild(btn);
  }

  function onRetry(cb) { _retryCallback = cb; }

  function updateMessageStatus(bubbleEl, status) {
    if (!bubbleEl) return;
    const statusEl = bubbleEl.querySelector('[data-status-el="true"]');
    if (!statusEl) return;
    statusEl.className = `msg-status ${_statusClass(status)}`;
    statusEl.textContent = _statusText(status);
  }

  function _statusClass(status) {
    const map = { pending: 'msg-status--pending', transmitting: 'msg-status--transmitting', delivered: 'msg-status--delivered', failed: 'msg-status--failed' };
    return map[status] || 'msg-status--pending';
  }

  function _statusText(status) {
    const map = { pending: 'PENDING', transmitting: 'TRANSMITTING...', delivered: 'DELIVERED ✓', failed: 'FAILED · TAP RETRY', sent: 'SENT' };
    return map[status] || (status || 'PENDING').toUpperCase();
  }

  function _addRecentMessage({ text, senderId, direction }) {
    const container = document.getElementById('recentMessages');
    if (!container) return;
    const empty = container.querySelector('.empty-state');
    if (empty) empty.remove();

    const div = document.createElement('div');
    div.className = `recent-msg recent-msg--${direction}`;
    div.innerHTML = `
      <span class="recent-msg-sender">${direction === 'out' ? 'YOU' : _escHtml(_displayNameFor(senderId))}</span>
      <span class="recent-msg-text">${_escHtml(text)}</span>`;

    container.appendChild(div);
    while (container.children.length > 5) container.removeChild(container.firstChild);
  }

  function setTransmitting(active, label) {
    const indicator = document.getElementById('txIndicator');
    if (!indicator) return;
    indicator.style.display = active ? 'flex' : 'none';
    const lbl = document.getElementById('txLabel');
    if (lbl) lbl.textContent = label || 'TRANSMITTING';
    const spectroLiveBadge = document.getElementById('spectroLiveBadge');
    if (spectroLiveBadge) spectroLiveBadge.textContent = active ? 'TX' : (_isEngineRunning ? 'LIVE' : 'IDLE');
  }

  function logActivity({ type, text, timestamp }) {
    const event = { type, text, timestamp: timestamp || Date.now() };
    _activityEvents.unshift(event);
    if (_activityEvents.length > 200) _activityEvents.pop();
    _renderTimeline();
  }

  function _renderTimeline() {
    const container = document.getElementById('activityTimeline');
    if (!container) return;
    const filtered = _activityFilter === 'all' ? _activityEvents : _activityEvents.filter(e => e.type === _activityFilter);
    if (filtered.length === 0) { container.innerHTML = '<div class="empty-state">No events match this filter</div>'; return; }

    container.innerHTML = filtered.slice(0, 80).map(e => {
      const dotClass = `timeline-dot--${e.type}`;
      const textClass = e.type === 'sys' ? 'timeline-event--sys' : '';
      return `<div class="timeline-item">
        <div class="timeline-dot-col"><div class="timeline-dot ${dotClass}"></div></div>
        <div class="timeline-content">
          <div class="timeline-event ${textClass}">${_escHtml(e.text)}</div>
          <div class="timeline-time">${_formatTime(e.timestamp)}</div>
        </div>
      </div>`;
    }).join('');
  }

  function _bindActivityFilters() {
    document.querySelectorAll('.filter-btn[data-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        _activityFilter = btn.dataset.filter;
        _renderTimeline();
      });
    });
  }

  function _renderProfileStats() {
    const map = {
      statMessagesSent: _profileStats.sent,
      statMessagesRcvd: _profileStats.received,
      statPeersTotal:   _profileStats.peers,
      statSOSSent:      _profileStats.sos,
      statRelayed:      _profileStats.relayed
    };
    Object.entries(map).forEach(([id, val]) => { const el = document.getElementById(id); if (el) el.textContent = val; });
  }

  function incrementSOS() {
    _profileStats.sos++;
    const el = document.getElementById('statSOSSent');
    if (el) el.textContent = _profileStats.sos;
  }

  function incrementRelay() {
    _profileStats.relayed++;
    const el = document.getElementById('statRelayed');
    if (el) el.textContent = _profileStats.relayed;
  }

  function notifyIncoming() {
    if (_currentSection === 'chat') return;
    _unreadCount++;
    if ($navBadge) {
      $navBadge.textContent = _unreadCount > 99 ? '99+' : String(_unreadCount);
      $navBadge.style.display = '';
    }
    try { if (navigator.vibrate) navigator.vibrate(60); } catch (_) {}
  }

  function clearUnread() {
    _unreadCount = 0;
    if ($navBadge) $navBadge.style.display = 'none';
  }

  function _renderProfileAvatar(peerId) {
    const canvas = document.getElementById('profileAvatarCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = 120, h = 120, cx = 60, cy = 60;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#111520';
    ctx.beginPath(); ctx.arc(cx, cy, 60, 0, Math.PI * 2); ctx.fill();

    const seed = parseInt(peerId, 16) || 0;
    const points = 32;
    ctx.strokeStyle = 'rgba(244,110,26,0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i <= points; i++) {
      const angle = (i / points) * Math.PI * 2;
      const noise = Math.sin(angle * 5 + seed * 0.001) * 12 + Math.sin(angle * 11 + seed * 0.003) * 6;
      const r = 36 + noise;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.stroke();

    ctx.fillStyle = '#f46e1a';
    ctx.font = 'bold 22px Space Mono, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(peerId.slice(0, 4), cx, cy);
  }

  function startDashWave(analyser, bandLow, bandHigh) {
    const canvas = document.getElementById('dashWaveCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    function draw() {
      ctx.clearRect(0, 0, 200, 200);
      const cx = 100, cy = 100, r = 88;
      ctx.strokeStyle = 'rgba(244,110,26,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(244,110,26,0.05)';
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.7, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(244,110,26,0.07)';
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.45, 0, Math.PI * 2); ctx.stroke();

      if (analyser) {
        const bufLen = analyser.frequencyBinCount;
        const data = new Uint8Array(bufLen);
        analyser.getByteFrequencyData(data);
        const nyquist = 24000;
        const lo = Math.floor(bufLen * (bandLow / nyquist));
        const hi = Math.min(bufLen - 1, Math.floor(bufLen * (bandHigh / nyquist)));
        const slice = hi - lo;
        const points = 64;
        ctx.beginPath();
        for (let i = 0; i <= points; i++) {
          const angle = (i / points) * Math.PI * 2 - Math.PI / 2;
          const binIdx = lo + Math.floor((i / points) * slice);
          const val = data[Math.min(binIdx, bufLen - 1)] / 255;
          const radius = r * 0.45 + val * r * 0.45;
          const x = cx + Math.cos(angle) * radius;
          const y = cy + Math.sin(angle) * radius;
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = 'rgba(244,110,26,0.6)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = 'rgba(244,110,26,0.04)';
        ctx.fill();
      } else {
        const t = Date.now() * 0.001;
        ctx.beginPath();
        const pts = 64;
        for (let i = 0; i <= pts; i++) {
          const angle = (i / pts) * Math.PI * 2 - Math.PI / 2;
          const wave = Math.sin(angle * 4 + t * 2) * 6 + Math.sin(angle * 7 + t) * 3;
          const radius = r * 0.5 + wave;
          const x = cx + Math.cos(angle) * radius;
          const y = cy + Math.sin(angle) * radius;
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = 'rgba(244,110,26,0.25)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      requestAnimationFrame(draw);
    }
    draw();
  }

  function bindSettingsModeToggle(onToggle) {
    const btn = document.getElementById('settingsModeBtn');
    if (btn) {
      btn.addEventListener('click', () => {
        const goingAudible = btn.textContent === 'ULTRASONIC';
        onToggle(goingAudible);
      });
    }
  }

  function _formatTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function _escHtml(str) {
    if (typeof str !== 'string') return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function getCurrentChatTarget() { return _activeChatTarget; }
  function isEngineRunning() { return _isEngineRunning; }

  return {
    init, navigateTo, setEngineRunning, setMyPeerId, updateDashboard,
    showCalibration, setCalibrationProgress, renderPeers, addMessage,
    updateMessageStatus, attachRetry, onRetry, setTransmitting, logActivity,
    startDashWave, bindSettingsModeToggle, getCurrentChatTarget, isEngineRunning,
    incrementSOS, incrementRelay, notifyIncoming, clearUnread,
    getMyName, setMyName, setPeerName
  };
})();