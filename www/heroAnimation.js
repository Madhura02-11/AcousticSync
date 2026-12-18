/* ═══════════════════════════════════════════════════════════════════
   heroAnimation.js — AcousticSync Hero Canvas Animation
   ═══════════════════════════════════════════════════════════════════ */

const HeroAnimation = (() => {

  let _canvas, _ctx;
  let _W = 0, _H = 0;
  let _dpr = 1;
  let _raf = null;
  let _t = 0;
  let _transmitting = false;
  let _txPulses = [];
  let _waveRings = [];
  let _particles = [];
  let _freqBands = [];
  let _scanLine = 0;
  let _lastW = 0, _lastH = 0;

  const C = {
    orange:      '#f46e1a',
    gold:        '#f5c842',
    bg:          '#080a0e',
    grid:        'rgba(244,110,26,0.04)',
    gridBright:  'rgba(244,110,26,0.09)',
  };

  function init() {
    _canvas = document.getElementById('heroCanvas');
    if (!_canvas) return;
    _ctx = _canvas.getContext('2d');
    _dpr = window.devicePixelRatio || 1;

    _resize();
    window.addEventListener('resize', _resize);

    _buildFreqBands();
    _seedParticles(18);

    _loop();
  }

  function _resize() {
    _W = window.innerWidth;
    _H = window.innerHeight;

    _canvas.width  = Math.round(_W * _dpr);
    _canvas.height = Math.round(_H * _dpr);
    _canvas.style.width  = `${_W}px`;
    _canvas.style.height = `${_H}px`;

    _ctx.setTransform(_dpr, 0, 0, _dpr, 0, 0);

    if (_lastW !== _W || _lastH !== _H) {
      _buildFreqBands();
      _seedParticles(18);
      _lastW = _W; _lastH = _H;
    }
  }

  function _buildFreqBands() {
    _freqBands = [];
    const count = 9;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const yFrac = 0.3 + t * 0.4;
      _freqBands.push({
        yFrac,
        amp:      6 + Math.random() * 18,
        freq:     0.004 + Math.random() * 0.006,
        speed:    0.4 + Math.random() * 0.8,
        phase:    Math.random() * Math.PI * 2,
        opacity:  0.06 + (1 - Math.abs(t - 0.5) * 2) * 0.12,
        thick:    0.5 + (1 - Math.abs(t - 0.5) * 2) * 1.2,
      });
    }
  }

  function _seedParticles(n) {
    _particles = [];
    for (let i = 0; i < n; i++) _particles.push(_makeParticle(true));
  }

  function _makeParticle(spread = false) {
    const cy = _H * 0.5;
    return {
      x:      spread ? Math.random() * _W : -10,
      y:      cy + (Math.random() - 0.5) * _H * 0.45,
      vx:     0.6 + Math.random() * 1.4,
      vy:     (Math.random() - 0.5) * 0.3,
      r:      1 + Math.random() * 2.5,
      life:   1.0,
      decay:  0.0015 + Math.random() * 0.002,
      color:  Math.random() > 0.3 ? C.orange : C.gold,
      trail:  [],
      trailLen: Math.floor(4 + Math.random() * 10),
    };
  }

  function _addRing(x, y, color, maxR) {
    _waveRings.push({
      x, y, r: 4,
      maxR: maxR || Math.max(_W, _H) * 0.55,
      color: color || C.orange,
      life: 1
    });
  }

  function _addTxPulse() {
    const cx = _W * 0.5;
    const cy = _H * 0.5;
    _txPulses.push({ x: cx, y: cy, r: 0, maxR: _W * 0.5, life: 1 });
    for (let i = 0; i < 8; i++) {
      const p = _makeParticle(false);
      p.x = cx;
      p.y = cy + (Math.random() - 0.5) * 60;
      p.vx = 1.5 + Math.random() * 2.5;
      p.decay = 0.008;
      _particles.push(p);
    }
  }

  function setTransmitting(active) {
    const wasOff = !_transmitting;
    _transmitting = active;
    if (active && wasOff) {
      _addTxPulse();
      _addRing(_W * 0.5, _H * 0.5, C.orange);
    }
  }

  function _loop() {
    _t += 0.016;
    _update();
    _draw();
    _raf = requestAnimationFrame(_loop);
  }

  function _update() {
    if (Math.floor(_t * 0.25) !== Math.floor((_t - 0.016) * 0.25)) {
      _addRing(_W * 0.5, _H * 0.5, 'rgba(244,110,26,0.5)', Math.max(_W, _H) * 0.5);
    }

    if (_transmitting && Math.random() < 0.04) _addTxPulse();

    _waveRings = _waveRings.filter(ring => {
      ring.r += 1.8 + ring.r * 0.01;
      ring.life = 1 - ring.r / ring.maxR;
      return ring.life > 0;
    });

    _txPulses = _txPulses.filter(p => {
      p.r += 3.5;
      p.life = 1 - p.r / p.maxR;
      return p.life > 0;
    });

    for (let i = _particles.length - 1; i >= 0; i--) {
      const p = _particles[i];
      p.trail.unshift({ x: p.x, y: p.y });
      if (p.trail.length > p.trailLen) p.trail.pop();
      p.x += p.vx;
      p.y += p.vy;
      p.life -= p.decay;
      if (p.life <= 0 || p.x > _W + 20) {
        _particles.splice(i, 1);
        _particles.push(_makeParticle(false));
      }
    }

    _scanLine = (_scanLine + 1.2) % _W;
  }

  function _draw() {
    const ctx = _ctx;
    const W = _W, H = _H;

    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    _drawGrid(ctx, W, H);
    _drawFreqBands(ctx, W, H);

    for (const ring of _waveRings) {
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(244,110,26,${ring.life * 0.4})`;
      ctx.lineWidth = 1.5 * ring.life;
      ctx.stroke();
    }

    for (const p of _txPulses) {
      const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      grad.addColorStop(0,   `rgba(244,110,26,${p.life * 0.3})`);
      grad.addColorStop(0.6, `rgba(244,110,26,${p.life * 0.08})`);
      grad.addColorStop(1,   'rgba(244,110,26,0)');
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(244,110,26,${p.life * 0.7})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    for (const p of _particles) {
      for (let i = 0; i < p.trail.length; i++) {
        const alpha = (1 - i / p.trail.length) * p.life * 0.5;
        const tr = p.trail[i];
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, p.r * (1 - i / p.trail.length), 0, Math.PI * 2);
        ctx.fillStyle = _hexAlpha(p.color, alpha);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = _hexAlpha(p.color, p.life * 0.9);
      ctx.fill();

      const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3);
      grd.addColorStop(0, _hexAlpha(p.color, p.life * 0.3));
      grd.addColorStop(1, 'rgba(244,110,26,0)');
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 3, 0, Math.PI * 2);
      ctx.fillStyle = grd;
      ctx.fill();
    }

    _drawDeviceNode(ctx, W * 0.12, H * 0.5, 'TX');
    _drawDeviceNode(ctx, W * 0.88, H * 0.5, 'RX');
    _drawCenterEmitter(ctx, W * 0.5, H * 0.5);

    const scanGrad = ctx.createLinearGradient(_scanLine - 60, 0, _scanLine, 0);
    scanGrad.addColorStop(0, 'rgba(244,110,26,0)');
    scanGrad.addColorStop(1, 'rgba(244,110,26,0.06)');
    ctx.fillStyle = scanGrad;
    ctx.fillRect(_scanLine - 60, 0, 60, H);

    _drawVignette(ctx, W, H);
  }

  function _drawGrid(ctx, W, H) {
    const step = 48;
    ctx.lineWidth = 0.5;

    for (let x = 0; x <= W; x += step) {
      const distToCenter = Math.abs(x - W / 2) / (W / 2);
      ctx.strokeStyle = distToCenter < 0.15 ? C.gridBright : C.grid;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y <= H; y += step) {
      const distToCenter = Math.abs(y - H / 2) / (H / 2);
      ctx.strokeStyle = distToCenter < 0.15 ? C.gridBright : C.grid;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
  }

  function _drawFreqBands(ctx, W, H) {
    for (const band of _freqBands) {
      const y = H * band.yFrac;
      ctx.beginPath();
      ctx.moveTo(0, y);

      const steps = Math.ceil(W / 3);
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * W;
        const wave = Math.sin(x * band.freq + _t * band.speed + band.phase) * band.amp;
        const envelopeX = Math.sin((x / W) * Math.PI);
        ctx.lineTo(x, y + wave * envelopeX);
      }

      ctx.strokeStyle = `rgba(244,110,26,${band.opacity})`;
      ctx.lineWidth = band.thick;
      ctx.stroke();
    }
  }

  function _drawDeviceNode(ctx, x, y, label) {
    const pulse = 0.5 + 0.5 * Math.sin(_t * 1.5);

    ctx.beginPath();
    ctx.arc(x, y, 22 + pulse * 6, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(244,110,26,${0.08 + pulse * 0.07})`;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, 15, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(244,110,26,0.3)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const grad = ctx.createRadialGradient(x, y, 0, x, y, 10);
    grad.addColorStop(0, 'rgba(244,110,26,0.9)');
    grad.addColorStop(0.5, 'rgba(244,110,26,0.4)');
    grad.addColorStop(1, 'rgba(244,110,26,0)');
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = C.orange;
    ctx.fill();

    ctx.font = '700 9px Space Mono, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(244,110,26,0.7)';
    ctx.fillText(label, x, y + 28);

    ctx.strokeStyle = 'rgba(244,110,26,0.15)';
    ctx.lineWidth = 1;
    const arm = 18;
    ctx.beginPath();
    ctx.moveTo(x - arm, y); ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm); ctx.lineTo(x, y + arm);
    ctx.stroke();
  }

  function _drawCenterEmitter(ctx, cx, cy) {
    const t = _t;

    const rings = [
      { phase: 0,              r: 38, opacity: 0.35 },
      { phase: Math.PI * 0.67, r: 26, opacity: 0.45 },
      { phase: Math.PI * 1.33, r: 16, opacity: 0.6  },
    ];

    for (const ring of rings) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + ring.phase);
      ctx.beginPath();
      ctx.arc(cx, cy, ring.r + pulse * 4, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(244,110,26,${ring.opacity * (0.5 + 0.5 * pulse)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    const innerGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 28);
    const alpha = _transmitting ? 0.25 : 0.1;
    innerGlow.addColorStop(0, `rgba(244,110,26,${alpha})`);
    innerGlow.addColorStop(1, 'rgba(244,110,26,0)');
    ctx.beginPath();
    ctx.arc(cx, cy, 28, 0, Math.PI * 2);
    ctx.fillStyle = innerGlow;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = _transmitting ? C.gold : C.orange;
    if (_transmitting) ctx.shadowColor = C.gold;
    ctx.shadowBlur = _transmitting ? 16 : 8;
    ctx.fill();
    ctx.shadowBlur = 0;

    for (let side of [-1, 1]) {
      for (let k = 1; k <= 3; k++) {
        const arcR = 50 + k * 28;
        const arcAlpha = 0.15 - k * 0.04 + (side === 1 ? 0 : -0.02);
        const arcSpan = Math.PI * 0.35;
        const arcBase = side > 0 ? -arcSpan / 2 : Math.PI - arcSpan / 2;
        const waveOff = Math.sin(t * 2 + k * 0.8) * 0.06;
        ctx.beginPath();
        ctx.arc(cx, cy, arcR, arcBase + waveOff, arcBase + arcSpan + waveOff);
        ctx.strokeStyle = `rgba(244,110,26,${arcAlpha})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }

  function _drawVignette(ctx, W, H) {
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.8);
    v.addColorStop(0, 'rgba(8,10,14,0)');
    v.addColorStop(1, 'rgba(8,10,14,0.85)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }

  function _hexAlpha(hex, alpha) {
    if (hex.startsWith('rgba') || hex.startsWith('rgb')) return hex;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
  }

  function stop() {
    if (_raf) { cancelAnimationFrame(_raf); _raf = null; }
    window.removeEventListener('resize', _resize);
  }

  return { init, stop, setTransmitting };
})();