import { useStore } from '../game/store'

/** Tiny synthesized sounds (no audio files). Muted by the Sound setting. */
let ctx: AudioContext | null = null
let lastPlace = 0

function ac(): AudioContext | null {
  if (!useStore.getState().settings.sound) return null
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, delay = 0, slideTo?: number) {
  const c = ac()
  if (!c) return
  const t0 = c.currentTime + delay
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t0)
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur)
  g.gain.setValueAtTime(gain, t0)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  o.connect(g).connect(c.destination)
  o.start(t0)
  o.stop(t0 + dur + 0.02)
}

function thud(gain: number, freq = 180) {
  const c = ac()
  if (!c) return
  const len = Math.floor(c.sampleRate * 0.08)
  const buf = c.createBuffer(1, len, c.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3
  const src = c.createBufferSource()
  src.buffer = buf
  const f = c.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = freq * 6
  const g = c.createGain()
  g.gain.value = gain
  src.connect(f).connect(g).connect(c.destination)
  src.start()
}

export const sfx = {
  place() {
    const now = performance.now()
    if (now - lastPlace < 90) return
    lastPlace = now
    thud(0.25, 150 + Math.random() * 80)
  },
  complete() {
    tone(523, 0.12, 'square', 0.05)
    tone(659, 0.12, 'square', 0.05, 0.09)
    tone(784, 0.22, 'square', 0.05, 0.18)
  },
  undo() {
    tone(392, 0.12, 'square', 0.04, 0, 262)
  },
  day() {
    tone(330, 0.15, 'triangle', 0.08)
    tone(494, 0.25, 'triangle', 0.08, 0.12)
  },
  miss() {
    tone(196, 0.35, 'sawtooth', 0.04, 0, 98)
    thud(0.4, 90)
  },
  click() {
    tone(880, 0.04, 'square', 0.03)
  },
}
