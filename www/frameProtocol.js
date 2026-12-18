const FrameProtocol = (() => {
  function crc16(str) {
    let crc = 0x0000;
    for (let i = 0; i < str.length; i++) {
      crc ^= (str.charCodeAt(i) << 8);
      for (let b = 0; b < 8; b++) {
        crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
        crc &= 0xFFFF;
      }
    }
    return crc.toString(16).padStart(4, '0');
  }

  function buildFrame(type, senderId, seq, payload) {
    const seqStr = (seq & 0xFF).toString();
    const body = `${type}:${senderId}:${seqStr}:${payload}`;
    const checksum = crc16(body);
    return `${body}:${checksum}`;
  }

  function parseFrame(raw) {
    if (typeof raw !== 'string' || raw.length === 0) {
      return { valid: false, reason: 'empty' };
    }
    const firstColon = raw.indexOf(':');
    const secondColon = raw.indexOf(':', firstColon + 1);
    const thirdColon = raw.indexOf(':', secondColon + 1);
    const lastColon = raw.lastIndexOf(':');

    if (firstColon < 0 || secondColon < 0 || thirdColon < 0 || lastColon <= thirdColon) {
      return { valid: false, reason: 'malformed: missing fields' };
    }

    const type = raw.slice(0, firstColon);
    const sender = raw.slice(firstColon + 1, secondColon);
    const seqStr = raw.slice(secondColon + 1, thirdColon);
    const payload = raw.slice(thirdColon + 1, lastColon);
    const receivedCrc = raw.slice(lastColon + 1);

    if (!['MSG', 'ACK', 'PING', 'SOS', 'HELLO'].includes(type)) {
      return { valid: false, reason: `unknown type: ${type}` };
    }
    const seq = parseInt(seqStr, 10);
    if (Number.isNaN(seq)) {
      return { valid: false, reason: 'bad sequence number' };
    }
    if (!/^[0-9a-f]{4}$/i.test(receivedCrc)) {
      return { valid: false, reason: 'malformed checksum field' };
    }

    const body = `${type}:${sender}:${seqStr}:${payload}`;
    const expectedCrc = crc16(body);
    if (expectedCrc.toLowerCase() !== receivedCrc.toLowerCase()) {
      return { valid: false, reason: 'CRC mismatch' };
    }

    return { valid: true, type, sender, seq, payload };
  }

  return { crc16, buildFrame, parseFrame };
})();