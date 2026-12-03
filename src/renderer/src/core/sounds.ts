/**
 * The one built-in UI sound set.
 *
 * The tones are synthesised with Web Audio at runtime, so the app ships no
 * audio assets and needs no network access. Sound is off by default and the
 * user can only enable it and change its volume.
 */

/** A UI moment that can produce a sound. */
export type SoundEvent =
  | 'save'
  | 'open'
  | 'close'
  | 'newTab'
  | 'error'
  | 'toggle'
  | 'command'
  | 'complete'
  | 'notification'
  | 'backspace'
  | 'toggleSidebar'

/** A tiny synthesiser description. */
export interface SynthSpec {
  /** Start frequency in Hz. */
  freq: number
  /** Optional second oscillator frequency (Hz). */
  freq2?: number
  /** Duration in seconds (0.02 - 0.6). */
  duration: number
  type: 'sine' | 'square' | 'triangle' | 'sawtooth'
  /** Peak gain of the envelope (0.05 - 0.6). */
  gain: number
  /** Optional exponential sweep target in Hz. */
  sweep?: number
  /** Optional short noise burst mixed in (0 - 1). */
  noise?: number
  /** Delay before the tone starts, in seconds. */
  delay?: number
}

/** Compact builder so the event table stays readable. */
function tone(
  freq: number,
  duration: number,
  type: SynthSpec['type'],
  gain: number,
  extra: Partial<SynthSpec> = {},
): SynthSpec {
  return { freq, duration, type, gain, ...extra }
}

/** The built-in sound set: soft, short cues that stay out of the way. */
const SOUNDS: Partial<Record<SoundEvent, SynthSpec>> = {
  save: tone(660, 0.09, 'sine', 0.1, { sweep: 880 }),
  open: tone(520, 0.08, 'sine', 0.09, { sweep: 700 }),
  close: tone(440, 0.08, 'sine', 0.08, { sweep: 330 }),
  newTab: tone(740, 0.06, 'sine', 0.08),
  error: tone(220, 0.16, 'sine', 0.16, { freq2: 233 }),
  toggle: tone(880, 0.05, 'sine', 0.09),
  command: tone(620, 0.07, 'sine', 0.1, { freq2: 930 }),
  complete: tone(660, 0.12, 'sine', 0.11, { freq2: 990 }),
  notification: tone(740, 0.1, 'sine', 0.11, { freq2: 1109 }),
  backspace: tone(300, 0.05, 'sine', 0.06),
  toggleSidebar: tone(500, 0.07, 'sine', 0.09, { sweep: 700 }),
}

/* ------------------------------------------------------------------ */
/* Runtime synthesiser                                                 */
/* ------------------------------------------------------------------ */

const ATTACK = 0.005
const MIN_DURATION = 0.02
const MAX_DURATION = 0.6

let audioContext: AudioContext | null = null
let masterGain: GainNode | null = null
let noiseBuffer: AudioBuffer | null = null
let masterVolume = 1
const live = new Set<AudioScheduledSourceNode>()

/** Create (or reuse) the shared AudioContext. Returns null when unavailable. */
function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (audioContext) return audioContext
  try {
    const scope = window as unknown as {
      AudioContext?: typeof AudioContext
      webkitAudioContext?: typeof AudioContext
    }
    const Ctor = scope.AudioContext ?? scope.webkitAudioContext
    if (!Ctor) return null
    const ctx = new Ctor()
    const gain = ctx.createGain()
    gain.gain.value = masterVolume
    gain.connect(ctx.destination)
    audioContext = ctx
    masterGain = gain
    return ctx
  } catch {
    audioContext = null
    masterGain = null
    return null
  }
}

/** A short buffer of white noise, reused for every percussive burst. */
function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.5))
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1
  noiseBuffer = buffer
  return buffer
}

/** Remember a source node so `stopSounds` can silence it. */
function track(node: AudioScheduledSourceNode): void {
  live.add(node)
  node.onended = () => {
    live.delete(node)
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, value))
}

/**
 * Play an event with the built-in sound set. Never throws.
 *
 * @param event  the UI moment to react to
 * @param volume 0 - 1, applied to the master gain
 */
export function playSound(event: SoundEvent, volume = 1): void {
  try {
    const level = clamp(volume, 0, 1)
    masterVolume = level
    if (level <= 0) return

    const spec = SOUNDS[event]
    if (!spec) return

    const ctx = getContext()
    if (!ctx || !masterGain) return

    if (ctx.state === 'suspended') {
      const resumed = ctx.resume()
      if (resumed && typeof resumed.catch === 'function') resumed.catch(() => undefined)
    }

    masterGain.gain.setValueAtTime(level, ctx.currentTime)

    const now = ctx.currentTime
    const start = now + Math.max(0, spec.delay ?? 0)
    const duration = clamp(spec.duration, MIN_DURATION, MAX_DURATION)
    const peak = clamp(spec.gain, 0.01, 0.9)
    const stopAt = start + duration + 0.02

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, start)
    env.gain.exponentialRampToValueAtTime(peak, start + ATTACK)
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    env.connect(masterGain)

    const primary = ctx.createOscillator()
    primary.type = spec.type
    primary.frequency.setValueAtTime(Math.max(1, spec.freq), start)
    if (spec.sweep && spec.sweep > 0) {
      primary.frequency.exponentialRampToValueAtTime(Math.max(1, spec.sweep), start + duration)
    }
    primary.connect(env)
    primary.start(start)
    primary.stop(stopAt)
    track(primary)

    if (spec.freq2 && spec.freq2 > 0) {
      const second = ctx.createOscillator()
      second.type = spec.type
      second.frequency.setValueAtTime(Math.max(1, spec.freq2), start)
      if (spec.sweep && spec.sweep > 0) {
        const ratio = spec.freq2 / Math.max(1, spec.freq)
        second.frequency.exponentialRampToValueAtTime(Math.max(1, spec.sweep * ratio), start + duration)
      }
      const mix = ctx.createGain()
      mix.gain.value = 0.6
      second.connect(mix)
      mix.connect(env)
      second.start(start)
      second.stop(stopAt)
      track(second)
    }

    if (spec.noise && spec.noise > 0) {
      const source = ctx.createBufferSource()
      source.buffer = getNoiseBuffer(ctx)
      const filter = ctx.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = clamp(spec.freq * 3, 400, 8000)
      filter.Q.value = 1.2
      const burst = ctx.createGain()
      const burstDur = Math.min(duration, 0.08)
      const burstLevel = Math.max(0.0002, Math.min(1, spec.noise) * peak * 0.9)
      burst.gain.setValueAtTime(0.0001, start)
      burst.gain.exponentialRampToValueAtTime(burstLevel, start + 0.003)
      burst.gain.exponentialRampToValueAtTime(0.0001, start + burstDur)
      source.connect(filter)
      filter.connect(burst)
      burst.connect(masterGain)
      const offset = Math.random() * Math.max(0, source.buffer.duration - burstDur)
      source.start(start, offset, burstDur)
      source.stop(start + burstDur + 0.02)
      track(source)
    }
  } catch {
    // Sound is a nicety: never let it break the app.
  }
}

/** Stop everything (used when the app is muted). */
export function stopSounds(): void {
  try {
    for (const node of live) {
      try {
        node.stop()
      } catch {
        // Already stopped.
      }
      try {
        node.disconnect()
      } catch {
        // Not connected.
      }
    }
    live.clear()
    if (masterGain && audioContext) {
      masterGain.gain.setValueAtTime(masterVolume, audioContext.currentTime)
    }
  } catch {
    // Nothing to stop.
  }
}
