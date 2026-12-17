/**
 * AcousticProcessor — minimal AudioWorklet passthrough that exposes
 * live mic PCM to the main thread for spectral inspection. Kept small:
 * the primary decode path uses MediaRecorder + offline decoding, this
 * worklet gives the UI a real-time level meter for the LATCH screen.
 */

class AcousticProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0]) {
      const channel = input[0];
      let sum = 0;
      let ultrasonic = 0;
      for (let i = 0; i < channel.length; i++) {
        const s = channel[i];
        sum += s * s;
      }
      // Rough ultrasonic proxy: high-frequency energy via first-difference.
      for (let i = 1; i < channel.length; i++) {
        const d = channel[i] - channel[i - 1];
        ultrasonic += d * d;
      }
      this.port.postMessage({
        rms: Math.sqrt(sum / channel.length),
        hf: Math.sqrt(ultrasonic / channel.length),
      });
    }
    return true;
  }
}

registerProcessor('acoustic-processor', AcousticProcessor);
