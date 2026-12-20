import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '..', 'public', 'audio');
mkdirSync(outDir, { recursive: true });

const SAMPLE_RATE = 22050;

function writeWav(filename, samples) {
  const numSamples = samples.length;
  const buffer = Buffer.alloc(44 + numSamples * 2);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 2, 40);

  let peak = 0;
  for (let i = 0; i < numSamples; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  const scale = peak > 0.9 ? 0.9 / peak : 1;

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] * scale));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  writeFileSync(join(outDir, filename), buffer);
}

function makeRng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

function makeBuf(durationSec) {
  return new Float64Array(Math.floor(SAMPLE_RATE * durationSec));
}

function lowpass(arr, alpha) {
  let prev = 0;
  for (let i = 0; i < arr.length; i++) {
    prev += alpha * (arr[i] - prev);
    arr[i] = prev;
  }
}

// 1. dice-roll.wav: rattling wooden dice tumbles settling on the board
{
  const buf = makeBuf(0.46);
  const rand = makeRng(101);
  const hits = [
    { at: 0.0, freq: 520, amp: 0.55 },
    { at: 0.065, freq: 640, amp: 0.5 },
    { at: 0.13, freq: 470, amp: 0.6 },
    { at: 0.21, freq: 590, amp: 0.48 },
    { at: 0.29, freq: 420, amp: 0.65 },
    { at: 0.365, freq: 380, amp: 0.42 },
  ];
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    let v = 0;
    for (const h of hits) {
      if (t >= h.at) {
        const dt = t - h.at;
        v +=
          (Math.sin(2 * Math.PI * h.freq * dt) * 0.45 +
            Math.sin(2 * Math.PI * (h.freq * 1.47) * dt) * 0.22 +
            rand() * 0.38) *
          Math.exp(-dt * 68) *
          h.amp;
      }
    }
    buf[i] = v;
  }
  lowpass(buf, 0.55);
  writeWav('dice-roll.wav', buf);
}

// 2. card-swish.wav: crisp card deal / production swish
{
  const buf = makeBuf(0.18);
  const rand = makeRng(202);
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const env =
      Math.sin(Math.min(1, t / 0.03) * (Math.PI / 2)) * Math.exp(-t * 22);
    buf[i] = rand() * env * 0.62;
  }
  lowpass(buf, 0.36);
  writeWav('card-swish.wav', buf);
}

// 3. build-thunk.wav: solid wooden settlement/road/city placement thunk
{
  const buf = makeBuf(0.22);
  const rand = makeRng(303);
  let phase = 0;
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 145 + 115 * Math.exp(-t * 35);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const body = Math.sin(phase) * Math.exp(-t * 20) * 0.72;
    const knock = Math.sin(2 * Math.PI * 360 * t) * Math.exp(-t * 48) * 0.3;
    const click = rand() * Math.exp(-t * 95) * 0.32;
    buf[i] = body + knock + click;
  }
  lowpass(buf, 0.52);
  writeWav('build-thunk.wav', buf);
}

// 4. robber-thud.wav: deep ominous wooden thud when moving the robber
{
  const buf = makeBuf(0.36);
  const rand = makeRng(404);
  let phase = 0;
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 62 + 58 * Math.exp(-t * 24);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const low = Math.sin(phase) * Math.exp(-t * 9) * 0.85;
    const grit = rand() * Math.exp(-t * 75) * 0.3;
    buf[i] = low + grit;
  }
  lowpass(buf, 0.4);
  writeWav('robber-thud.wav', buf);
}

// 5. turn-chime.wav: warm two-note chime when it becomes your turn (C5 -> G5)
{
  const buf = makeBuf(0.45);
  const notes = [
    { start: 0.0, freq: 523.25 },
    { start: 0.095, freq: 783.99 },
  ];
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    let val = 0;
    for (const n of notes) {
      if (t >= n.start) {
        const dt = t - n.start;
        const atk = Math.min(1, dt / 0.008);
        val +=
          (Math.sin(2 * Math.PI * n.freq * dt) * 0.45 +
            Math.sin(2 * Math.PI * n.freq * 2 * dt) * 0.14) *
          Math.exp(-dt * 8.5) *
          atk;
      }
    }
    buf[i] = val;
  }
  writeWav('turn-chime.wav', buf);
}

// 6. trade-ping.wav: crisp notification ping on incoming trade offer
{
  const buf = makeBuf(0.32);
  const partials = [
    [880, 0.42, 11],
    [1318.5, 0.25, 13],
    [1760, 0.12, 18],
  ];
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const atk = Math.min(1, t / 0.006);
    let val = 0;
    for (const [freq, amp, decay] of partials) {
      val += Math.sin(2 * Math.PI * freq * t) * amp * Math.exp(-t * decay);
    }
    buf[i] = val * atk;
  }
  writeWav('trade-ping.wav', buf);
}

console.log(`Generated 6 Catan sound effects in ${outDir}`);
