// txQueue.js — priority queue for acoustic transmissions

const TxQueue = (() => {
  const PRIORITY = { SOS: 0, ACK: 1, BYE: 2, RELAY: 3, MSG: 4, PING: 5 };
  let queue = [];
  let busy = false;
  let transmitFn = null;
  let seq = 0;

  function configure(fn) {
    transmitFn = fn;
  }

  function enqueue(type, frameString) {
    const priority = PRIORITY[type] ?? 5;
    return new Promise((resolve, reject) => {
      queue.push({ type, priority, frameString, resolve, reject, order: seq++ });
      queue.sort((a, b) => (a.priority - b.priority) || (a.order - b.order));
      processNext();
    });
  }

  async function processNext() {
    if (busy || queue.length === 0) return;
    if (!transmitFn) {
      console.error('TxQueue not configured');
      return;
    }
    busy = true;
    const item = queue.shift();
    try {
      await transmitFn(item.frameString);
      item.resolve();
    } catch (err) {
      item.reject(err);
    } finally {
      busy = false;
      processNext();
    }
  }

  function queueLength() { return queue.length; }
  function isBusy() { return busy; }

  function reset() {
    queue.forEach((item) => item.reject(new Error('TxQueue reset')));
    queue = [];
    busy = false;
  }

  function snapshot() {
    const counts = {};
    for (const item of queue) counts[item.type] = (counts[item.type] || 0) + 1;
    return { busy, queued: queue.length, byType: counts };
  }

  return { configure, enqueue, queueLength, isBusy, snapshot, reset, PRIORITY };
})();