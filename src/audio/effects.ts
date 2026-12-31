const sounds = {
  key: { frequency: 610, duration: .042, volume: .032, texture: .48 },
  error: { frequency: 196, duration: .105, volume: .054, texture: .2 },
  ready: { frequency: 392, duration: .18, volume: .028, texture: .04 },
  finish: { frequency: 523.25, duration: .32, volume: .045, texture: 0 },
  resolve: { frequency: 784, duration: .45, volume: .032, texture: 0 }
};

const journeySounds = {
  tap: { frequency: 355, duration: .062, volume: .043 },
  miss: { frequency: 245, duration: .085, volume: .038 },
  select: { frequency: 465, duration: .075, volume: .036 },
  chime: { frequency: 523.25, duration: .56, volume: .032 }
};

type JourneySound = keyof typeof journeySounds;
type Sound = keyof typeof sounds | JourneySound;
const buffers = new Map<Sound, AudioBuffer>();
let enabled = true;
let context: AudioContext | undefined;
let output: GainNode | undefined;

function synthesizeJourney(audio: AudioContext, sound: JourneySound): AudioBuffer {
  const { frequency, duration, volume } = journeySounds[sound];
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  const chime = sound === 'chime';
  const brightness = sound === 'miss' ? .28 : .72;
  const smoothing = 1 - Math.exp(-2 * Math.PI * 2500 / audio.sampleRate);
  let noise = 0;
  for (let frame = 0; frame < samples.length; frame++) {
    const t = frame / audio.sampleRate;
    const phase = 2 * Math.PI * frequency * t;
    const attack = Math.min(1, t / (chime ? .009 : .0009));
    const fade = (1 - t / duration) ** 2;
    let sample: number;
    if (chime) {
      sample = Math.sin(phase) + .32 * Math.sin(phase * 2) * Math.exp(-9 * t)
        + .13 * Math.sin(phase * 3.01) * Math.exp(-18 * t);
    } else {
      noise += smoothing * (Math.random() * 2 - 1 - noise);
      const body = Math.sin(phase + 1.6 * (1 - Math.exp(-210 * t))) * Math.exp(-95 * t);
      const click = (Math.sin(phase * 3.7) + .45 * Math.sin(phase * 5.3)) * Math.exp(-270 * t);
      sample = body + brightness * (click + noise * Math.exp(-130 * t));
    }
    samples[frame] = volume * attack * fade * sample;
  }
  return buffer;
}

function synthesize(audio: AudioContext, sound: keyof typeof sounds): AudioBuffer {
  const { frequency, duration, volume, texture } = sounds[sound];
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  const attack = Math.min(.008, duration * .035);
  for (let frame = 0; frame < samples.length; frame++) {
    const time = frame / audio.sampleRate;
    const phase = 2 * Math.PI * frequency * time;
    const tone = Math.sin(phase) + .24 * Math.sin(phase * 2) * Math.exp(-50 * time);
    const tap = (Math.random() * 2 - 1) * texture * Math.exp(-300 * time);
    const envelope = Math.min(time / attack, 1) * (1 - time / duration) ** 4;
    samples[frame] = volume * envelope * (tone + tap);
  }
  return buffer;
}

function isJourneySound(sound: Sound): sound is JourneySound {
  return sound in journeySounds;
}

function play(sound: Sound, delay = 0, rate = 1) {
  if (!enabled || typeof AudioContext === 'undefined') return;
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
  if (!output) {
    output = context.createGain();
    output.connect(context.destination);
  }
  const buffer = buffers.get(sound) ?? (isJourneySound(sound)
    ? synthesizeJourney(context, sound)
    : synthesize(context, sound));
  buffers.set(sound, buffer);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  source.connect(output);
  source.start(context.currentTime + delay);
}

export function toggleEffects(journey = false) {
  enabled = !enabled;
  if (output && context) output.gain.setTargetAtTime(enabled ? 1 : 0, context.currentTime, .005);
  if (enabled) play(journey ? 'select' : 'ready');
  return enabled;
}

export function playKey(correct: boolean) {
  play(correct ? 'key' : 'error');
}

export function playJourneyKey(correct: boolean) {
  play(correct ? 'tap' : 'miss', 0, .93 + Math.random() * .14);
}

export function playJourneySelection() {
  play('select');
}

export function playDropdownOpen() {
  play('select', 0, 1.1);
  play('select', .055, .82);
}

export function playDropdownChoice() {
  play('select', 0, 1.32);
}

export function playJourneyComplete() {
  play('chime', 0, .75);
  play('chime', .13);
  play('chime', .26, 1.25);
}

export function playComplete() {
  play('finish');
  play('resolve', .105);
}

export function playReady() {
  play('ready');
}
