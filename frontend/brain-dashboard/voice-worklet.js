class Tap extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const frame = options?.processorOptions?.frame || 320;
    this.frame = frame;
    this.buf = new Int16Array(frame);
    this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      this.buf[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.n === this.frame) {
        this.port.postMessage(this.buf.slice(0).buffer, []);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor("tap", Tap);
