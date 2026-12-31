const sounds = {
  key: { frequency: 610, duration: .042, volume: .032, texture: .48 },
  error: { frequency: 196, duration: .105, volume: .054, texture: .2 },
  ready: { frequency: 392, duration: .18, volume: .028, texture: .04 },
  finish: { frequency: 523.25, duration: .32, volume: .045, texture: 0 },
  resolve: { frequency: 784, duration: .45, volume: .032, texture: 0 }
};

type Sound = keyof typeof sounds;
const buffers = new Map<Sound, AudioBuffer>();
let enabled = true;
let context: AudioContext | undefined;
let output: GainNode | undefined;

function synthesize(audio: AudioContext, sound: Sound): AudioBuffer {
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

function play(sound: Sound, delay = 0) {
  if (!enabled || typeof AudioContext === 'undefined') return;
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
  if (!output) {
    output = context.createGain();
    output.connect(context.destination);
  }
  const buffer = buffers.get(sound) ?? synthesize(context, sound);
  buffers.set(sound, buffer);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(output);
  source.start(context.currentTime + delay);
}

export function toggleEffects() {
  enabled = !enabled;
  if (output && context) output.gain.setTargetAtTime(enabled ? 1 : 0, context.currentTime, .005);
  if (enabled) playReady();
  return enabled;
}

export function playKey(correct: boolean) {
  play(correct ? 'key' : 'error');
}

export function playComplete() {
  play('finish');
  play('resolve', .105);
}

export function playReady() {
  play('ready');
}
