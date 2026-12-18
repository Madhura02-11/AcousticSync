// spectrogram.js — AcousticSync orange waterfall

class SpectrogramDrawer {
  constructor(canvasElement) {
    this.canvas   = canvasElement;
    this.ctx      = canvasElement.getContext('2d');
    this._sized   = false;
    window.addEventListener('resize', () => { this._sized = false; });
  }

  _ensureSized() {
    if (this._sized) return;
    this.canvas.width  = this.canvas.clientWidth  || this.canvas.width;
    this.canvas.height = this.canvas.clientHeight || this.canvas.height;
    this._sized = true;
  }

  draw(analyser, lowFreq = 15000, highFreq = 20000) {
    if (!analyser) return;

    this._ensureSized();
    const width  = this.canvas.width;
    const height = this.canvas.height;
    const ctx    = this.ctx;

    const freqData = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(freqData);

    // Scroll existing image 2px to the left
    const imgData = ctx.getImageData(2, 0, width - 2, height);
    ctx.putImageData(imgData, 0, 0);

    const binMin = Math.floor(lowFreq  / (48000 / 2048));
    const binMax = Math.floor(highFreq / (48000 / 2048));

    for (let i = 0; i < height; i++) {
      const binIndex = Math.floor(binMin + (i / height) * (binMax - binMin));
      const val = freqData[Math.min(binIndex, freqData.length - 1)] / 255;

      const r = Math.round(8  + val * 247);
      const g = Math.round(10 + val * 100);
      const b = Math.round(14 + val * 12);
      const a = val * 0.85 + 0.05;

      ctx.fillStyle = `rgba(${r},${g},${b},${a})`;
      ctx.fillRect(width - 2, height - i - 1, 2, 1);
    }

    requestAnimationFrame(() =>
      this.draw(analyser, this._currentLow ?? lowFreq, this._currentHigh ?? highFreq)
    );
  }

  setBand(lowFreq, highFreq) {
    this._currentLow  = lowFreq;
    this._currentHigh = highFreq;
  }
}