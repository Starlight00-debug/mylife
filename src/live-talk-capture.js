// Keep the partial downsample and PCM frame across render callbacks.
class LiveTalkCapture extends AudioWorkletProcessor {
  step = 0;
  sum = 0;
  count = 0;
  used = 0;
  frame = new ArrayBuffer(640);
  pcm = new DataView(this.frame);

  process(inputs) {
    for (const sample of inputs[0]?.[0] ?? []) {
      this.sum += sample;
      this.count++;
      this.step += 16000;
      if (this.step < sampleRate) continue;
      this.step -= sampleRate;
      const value = Math.max(-1, Math.min(1, this.sum / this.count));
      this.pcm.setInt16(
        this.used,
        value < 0 ? value * 32768 : value * 32767,
        true,
      );
      this.used += 2;
      this.count = 0;
      this.sum = 0;
      if (this.used === this.frame.byteLength) {
        this.port.postMessage(this.frame, [this.frame]);
        this.frame = new ArrayBuffer(640);
        this.pcm = new DataView(this.frame);
        this.used = 0;
      }
    }
    return true;
  }
}

registerProcessor("live-talk-capture", LiveTalkCapture);
