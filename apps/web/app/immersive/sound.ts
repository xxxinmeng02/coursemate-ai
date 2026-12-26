import type { CoverId } from "./covers";

/** A melody the browser makes itself: four chords, played slowly with a few random notes on top. */
export type Melody = { title: string; cover: CoverId; bpm: number; chords: number[][]; beat: boolean };

export const MELODIES: Melody[] = [
  { title: "落日飞行", cover: "dusk", bpm: 74, chords: [[50, 57, 61, 66], [47, 54, 57, 62], [43, 50, 54, 59], [45, 52, 55, 61]], beat: true },
  { title: "花房", cover: "bloom", bpm: 88, chords: [[48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 53, 59]], beat: true },
  { title: "潮汐", cover: "tide", bpm: 56, chords: [[52, 59, 62, 66], [48, 55, 59, 64], [43, 50, 55, 59], [50, 57, 62, 66]], beat: false },
  { title: "霓虹雨", cover: "neon", bpm: 82, chords: [[45, 52, 55, 60], [41, 48, 52, 57], [48, 55, 59, 64], [40, 47, 50, 55]], beat: true },
  { title: "田野", cover: "field", bpm: 68, chords: [[43, 50, 55, 59], [48, 55, 60, 64], [40, 47, 52, 55], [50, 54, 57, 62]], beat: false },
  { title: "山水之间", cover: "ink", bpm: 50, chords: [[50, 57, 62, 64], [48, 55, 60, 64], [45, 52, 57, 62], [43, 50, 57, 62]], beat: false },
];

const MELODY_SECONDS = 180;
const STEPS_PER_CHORD = 16;
const pitch = (note: number) => 440 * 2 ** ((note - 69) / 12);

type Noise = "rain" | "sea";
type Source = { melody: Melody } | { url: string };

/** Everything that runs through Web Audio only exists after the student's first click. */
type Graph = {
  context: AudioContext; analyser: AnalyserNode; bins: Uint8Array<ArrayBuffer>;
  melody: GainNode; echo: ConvolverNode; noise: Record<Noise, GainNode>;
};

/** Plays melodies, the student's own files and rain or sea noise, and measures how loud the music is. */
export class Sound {
  private graph: Graph | null = null;
  private readonly audio = new Audio();
  private readonly volume: Record<Noise, number> = { rain: 0, sea: 0 };
  private source: Source | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private step = 0;
  private nextNote = 0;
  private seconds = 0;
  playing = false;

  constructor(private readonly onEnd: () => void) {
    this.audio.addEventListener("ended", onEnd);
  }

  load(source: Source) {
    this.stop();
    this.source = source;
    this.step = 0;
    this.seconds = 0;
    if ("url" in source) this.audio.src = source.url;
  }

  async start() {
    if (!this.source) return;
    const graph = this.unlock();
    this.playing = true;
    if ("url" in this.source) return this.audio.play();
    const now = graph.context.currentTime;
    graph.melody.gain.cancelScheduledValues(now);
    graph.melody.gain.setTargetAtTime(0.55, now, 0.4);
    this.nextNote = now + 0.08;
    clearInterval(this.timer);
    const queue = () => {
      // Browsers slow timers in hidden tabs to one a second, so queue further ahead there.
      const ahead = document.hidden ? 1.5 : 0.4;
      while (this.playing && this.nextNote < graph.context.currentTime + ahead) this.playStep(graph);
    };
    queue();
    this.timer = setInterval(queue, 100);
  }

  stop() {
    this.playing = false;
    clearInterval(this.timer);
    this.audio.pause();
    if (this.graph) this.graph.melody.gain.setTargetAtTime(0, this.graph.context.currentTime, 0.15);
  }

  setNoise(kind: Noise, volume: number, start: boolean) {
    this.volume[kind] = volume;
    if (start) this.unlock();
    this.graph?.noise[kind].gain.setTargetAtTime(volume * (kind === "sea" ? 0.5 : 0.12), this.graph.context.currentTime, 0.3);
  }

  /** Two soft bells at the end of a focus round. */
  chime() {
    const graph = this.unlock();
    const now = graph.context.currentTime;
    [76, 83].forEach((note, index) => this.bell(graph, pitch(note), now + index * 0.35, graph.context.destination, 0.12));
  }

  /** Seconds played and the length in seconds. The length is 0 until it is known. */
  clock() {
    if (!this.source) return { position: 0, duration: 0 };
    if ("melody" in this.source) return { position: Math.min(this.seconds, MELODY_SECONDS), duration: MELODY_SECONDS };
    const { currentTime, duration } = this.audio;
    return { position: currentTime, duration: Number.isFinite(duration) ? duration : 0 };
  }

  seek(position: number) {
    if (!this.source) return;
    if ("url" in this.source) {
      this.audio.currentTime = position;
      return;
    }
    const length = 30 / this.source.melody.bpm;
    this.step = Math.floor(position / length);
    this.seconds = this.step * length;
  }

  /** Bass and overall loudness from 0 to about 1. */
  levels(): [number, number] {
    if (!this.playing || !this.graph) return [0, 0];
    const { analyser, bins } = this.graph;
    analyser.getByteFrequencyData(bins);
    const mean = (from: number, to: number) => bins.subarray(from, to).reduce((sum, value) => sum + value, 0) / (to - from) / 255;
    return [Math.max(0, mean(0, 5) - 0.45) * 1.6, mean(5, 90)];
  }

  /** Browsers only allow sound after a click, so call this from one. */
  unlock(): Graph {
    this.graph ??= this.build();
    void this.graph.context.resume();
    return this.graph;
  }

  private build(): Graph {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    analyser.connect(context.destination);
    const melody = context.createGain();
    melody.gain.value = 0;
    melody.connect(analyser);

    const length = context.sampleRate * 3;
    const impulse = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2.8;
    }
    const echo = context.createConvolver();
    echo.buffer = impulse;
    const wet = context.createGain();
    wet.gain.value = 0.5;
    echo.connect(wet).connect(melody);
    context.createMediaElementSource(this.audio).connect(analyser);

    const graph: Graph = {
      context, analyser, bins: new Uint8Array(analyser.frequencyBinCount), melody, echo,
      noise: this.buildNoise(context),
    };
    this.graph = graph;
    this.setNoise("rain", this.volume.rain, false);
    this.setNoise("sea", this.volume.sea, false);
    return graph;
  }

  private buildNoise(context: AudioContext): Record<Noise, GainNode> {
    const buffer = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const make = (type: BiquadFilterType, frequency: number, wave: boolean) => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      const swell = context.createGain();
      if (wave) {
        const slow = context.createOscillator();
        const amount = context.createGain();
        slow.frequency.value = 0.11;
        amount.gain.value = 0.45;
        swell.gain.value = 0.55;
        slow.connect(amount).connect(swell.gain);
        slow.start();
      }
      const out = context.createGain();
      out.gain.value = 0;
      source.connect(filter).connect(swell).connect(out).connect(context.destination);
      source.start();
      return out;
    };
    return { rain: make("highpass", 1400, false), sea: make("lowpass", 520, true) };
  }

  private playStep(graph: Graph) {
    if (!this.source || !("melody" in this.source)) return;
    const { bpm, chords, beat } = this.source.melody;
    const length = 30 / bpm; // Half a beat.
    const step = this.step++;
    const at = this.nextNote;
    const chord = chords[Math.floor(step / STEPS_PER_CHORD) % chords.length];
    const position = step % STEPS_PER_CHORD;

    if (position === 0) {
      for (const note of chord) {
        this.pad(graph, pitch(note), at, length * 18, 0.085, "triangle", 900);
        this.pad(graph, pitch(note + 12), at, length * 18, 0.022, "sawtooth", 700);
      }
    }
    if (position === 0 || position === 10) this.pad(graph, pitch(chord[0] - 12), at, length * 6, 0.16, "sine", 400);
    if (Math.random() < (beat ? 0.62 : 0.42)) {
      const note = chord[Math.floor(Math.random() * chord.length)] + (Math.random() < 0.4 ? 24 : 12);
      this.bell(graph, pitch(note), at, graph.melody, 0.075);
    }
    if (beat && step % 4 === 0) this.kick(graph, at);

    this.nextNote += length;
    this.seconds += length;
    if (this.seconds > MELODY_SECONDS) {
      this.stop();
      this.onEnd();
    }
  }

  private pad({ context, melody, echo }: Graph, frequency: number, at: number, length: number, volume: number, type: OscillatorType, cutoff: number) {
    const tone = context.createOscillator();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    tone.type = type;
    tone.frequency.value = frequency;
    tone.detune.value = Math.random() * 10 - 5;
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + Math.min(0.9, length * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0004, at + length);
    tone.connect(filter).connect(gain);
    gain.connect(melody);
    gain.connect(echo);
    tone.start(at);
    tone.stop(at + length + 0.05);
  }

  private bell({ context, echo }: Graph, frequency: number, at: number, output: AudioNode, volume: number) {
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0004, at + 1.6);
    tone.connect(gain).connect(output);
    gain.connect(echo);
    tone.start(at);
    tone.stop(at + 1.7);
  }

  private kick({ context, melody }: Graph, at: number) {
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.frequency.setValueAtTime(105, at);
    tone.frequency.exponentialRampToValueAtTime(42, at + 0.14);
    gain.gain.setValueAtTime(0.3, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.3);
    tone.connect(gain).connect(melody);
    tone.start(at);
    tone.stop(at + 0.32);
  }
}
