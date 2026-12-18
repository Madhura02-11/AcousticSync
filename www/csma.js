const CSMA = (() => {

  function isChannelClear(analyser, audioCtx, noiseFloorRms) {
    const bufferLength = analyser.frequencyBinCount;
    const freqData = new Uint8Array(bufferLength);
    analyser.getByteFrequencyData(freqData);

    const nyquist = audioCtx.sampleRate / 2;
    const lowBin = Math.floor(bufferLength * (15000 / nyquist));
    const highBin = Math.min(bufferLength - 1, Math.floor(bufferLength * (20000 / nyquist)));

    let peak = 0;
    for (let i = lowBin; i <= highBin; i++) peak = Math.max(peak, freqData[i]);

    const busyThreshold = noiseFloorRms + 15;
    return peak < busyThreshold;
  }

  async function transmitWhenClear(analyser, audioCtx, noiseFloorRms, doTransmit, maxAttempts = 5, onBackoff = null) {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (isChannelClear(analyser, audioCtx, noiseFloorRms)) {
        await doTransmit();
        return true;
      }
      const backoff = 120 + Math.random() * 250;
      if (onBackoff) onBackoff(attempt + 1, Math.round(backoff));
      await new Promise((resolve) => setTimeout(resolve, backoff));
    }
    await doTransmit();
    return false;
  }

  return { isChannelClear, transmitWhenClear };
})();