// radar.js — AcousticSync orange radar

class RadarDrawer {
  constructor(canvasElement) {
    this.canvas    = canvasElement;
    this.ctx       = canvasElement.getContext('2d');
    this.angle     = 0;
    this._activeNodes  = new Map();
    this._isRunning    = false;
    this._loopStarted  = false;
  }

  draw(activeNodes, isRunning) {
    this._activeNodes = activeNodes;
    this._isRunning   = isRunning;
    if (!this._loopStarted) {
      this._loopStarted = true;
      this._loop();
    }
  }

  _loop() {
    const canvas = this.canvas;
    const ctx    = this.ctx;

    const W = canvas.clientWidth  || canvas.width  || 360;
    const H = canvas.clientHeight || canvas.height || 360;

    if (canvas.width !== W || canvas.height !== H) {
      canvas.width  = W;
      canvas.height = H;
    }

    const cx = W / 2;
    const cy = H / 2;
    const r  = Math.min(cx, cy) - 8;

    ctx.clearRect(0, 0, W, H);

    // Background fill
    ctx.fillStyle = '#080a0e';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Concentric range rings
    const ringCount = 4;
    for (let i = 1; i <= ringCount; i++) {
      const rr = r * (i / ringCount);
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.strokeStyle = i === ringCount
        ? 'rgba(244,110,26,0.18)'
        : 'rgba(244,110,26,0.07)';
      ctx.lineWidth = i === ringCount ? 1.2 : 0.8;
      ctx.stroke();
    }

    // Crosshair lines
    ctx.strokeStyle = 'rgba(244,110,26,0.07)';
    ctx.lineWidth = 0.8;
    for (let a = 0; a < 360; a += 45) {
      const rad = a * Math.PI / 180;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(rad) * r, cy + Math.sin(rad) * r);
      ctx.stroke();
    }

    // Outer border
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(244,110,26,0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Sweep arc (only when running)
    if (this._isRunning) {
      this.angle = (this.angle + 0.025) % (Math.PI * 2);

      const sweepSpan = 0.35;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, this.angle - sweepSpan, this.angle);
      ctx.closePath();
      ctx.fillStyle = 'rgba(244,110,26,0.07)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(
        cx + Math.cos(this.angle) * r,
        cy + Math.sin(this.angle) * r
      );
      ctx.strokeStyle = 'rgba(244,110,26,0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Peer nodes
    const now = Date.now();
    this._activeNodes.forEach((node, id) => {
      const stale    = (now - node.lastSeen) > 10000;
      const nodeAngle = (parseInt(id, 16) % 360) * (Math.PI / 180);
      const dist     = node.distance ?? 0.6;
      const nx       = cx + Math.cos(nodeAngle) * (r * dist);
      const ny       = cy + Math.sin(nodeAngle) * (r * dist);

      const rippleAlpha = stale ? 0.12 : 0.25 + 0.12 * Math.sin(Date.now() * 0.004 + parseInt(id, 16));
      ctx.beginPath();
      ctx.arc(nx, ny, 10, 0, Math.PI * 2);
      ctx.strokeStyle = stale
        ? `rgba(107,101,96,${rippleAlpha})`
        : `rgba(46,204,113,${rippleAlpha})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(nx, ny, 5, 0, Math.PI * 2);
      ctx.fillStyle = stale ? '#6b6560' : '#2ecc71';
      ctx.fill();

      if (!stale) {
        const glow = ctx.createRadialGradient(nx, ny, 0, nx, ny, 12);
        glow.addColorStop(0, 'rgba(46,204,113,0.35)');
        glow.addColorStop(1, 'rgba(46,204,113,0)');
        ctx.beginPath();
        ctx.arc(nx, ny, 12, 0, Math.PI * 2);
        ctx.fillStyle = glow;
        ctx.fill();
      }

      const label = (typeof node.signalLevel === 'number')
        ? `${id}  ${node.signalLevel}`
        : id;

      ctx.font = `600 ${Math.max(9, r * 0.038)}px Space Mono, monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      ctx.shadowColor = '#080a0e';
      ctx.shadowBlur  = 4;
      ctx.fillStyle   = stale ? 'rgba(107,101,96,0.8)' : 'rgba(240,236,228,0.85)';
      ctx.fillText(label, nx + 9, ny);
      ctx.shadowBlur  = 0;
    });

    // Centre dot
    const centreGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 14);
    centreGlow.addColorStop(0, 'rgba(244,110,26,0.6)');
    centreGlow.addColorStop(1, 'rgba(244,110,26,0)');
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.fillStyle = centreGlow;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#f46e1a';
    ctx.fill();

    requestAnimationFrame(() => this._loop());
  }
}