export type StageId = 'vibe' | 'generate' | 'stems' | 'edit' | 'earn';
export type EngineMode = 'fast' | 'master';
export type StemKey = 'voc' | 'drm' | 'bas' | 'syn';
export type ToolId = 'mixer' | 'fx' | 'keys' | 'drums' | 'code' | 'rework';

export interface Stage {
  id: StageId;
  index: number;
  code: string;
  label: string;
  title: string;
  copy: string;
  docs: string;
  angle: number;
  armYaw: number;
  armPitch: number;
  color: string;
}

export interface Stem {
  key: StemKey;
  stem: 'vocals' | 'drums' | 'bass' | 'other';
  label: string;
  name: string;
  color: string;
  defaultLevel: number;
}

export interface Tool {
  id: ToolId;
  label: string;
  title: string;
  copy: string;
  docs: string;
}

export const STAGES: readonly Stage[] = [
  {
    id: 'vibe',
    index: 0,
    code: '01',
    label: 'VIBE',
    title: 'Start from a vibe',
    copy: 'Start with a sentence, image, or hum. Songwriter fills the brief, lyrics, tempo, and key.',
    docs: '/app/vibe',
    angle: 36,
    armYaw: -15,
    armPitch: 2.2,
    color: '#ff00a0',
  },
  {
    id: 'generate',
    index: 1,
    code: '02',
    label: 'GENERATE',
    title: 'Generate a track',
    copy: 'Review style tags, duration, key, and voice in Control. Run Fast (8-step) or Master (50-step).',
    docs: '/app/generate',
    angle: 108,
    armYaw: -5,
    armPitch: -3.4,
    color: '#00ccff',
  },
  {
    id: 'stems',
    index: 2,
    code: '03',
    label: 'STEMS',
    title: 'Separate stems',
    copy: 'Isolate vocals, drums, bass, and synths into separate lanes. Audition and balance with M, S, and faders.',
    docs: '/app/extract-separate',
    angle: 180,
    armYaw: 0,
    armPitch: -3.4,
    color: '#ff00a0',
  },
  {
    id: 'edit',
    index: 3,
    code: '04',
    label: 'EDIT',
    title: 'Use the editor',
    copy: 'Drag the waveform to loop a section, then shape it with Mixer, FX, Keys, Drums, Code, or Rework.',
    docs: '/app/editor',
    angle: 252,
    armYaw: 9,
    armPitch: -3.4,
    color: '#00ff41',
  },
  {
    id: 'earn',
    index: 4,
    code: '05',
    label: 'EARN',
    title: 'Publish and license',
    copy: 'Set listening rates and remix licenses in Market. Every license pays 80% directly to the creator.',
    docs: '/app/licenses',
    angle: 324,
    armYaw: 15,
    armPitch: -3.4,
    color: '#00ff41',
  },
];

export const STEMS: readonly Stem[] = [
  { key: 'voc', stem: 'vocals', label: 'VOC', name: 'Vocals', color: '#00ccff', defaultLevel: 0.9 },
  { key: 'drm', stem: 'drums', label: 'DRM', name: 'Drums', color: '#00ff41', defaultLevel: 0.95 },
  { key: 'bas', stem: 'bass', label: 'BAS', name: 'Bass', color: '#ff00a0', defaultLevel: 0.85 },
  { key: 'syn', stem: 'other', label: 'SYN', name: 'Synths', color: '#ffaa00', defaultLevel: 0.85 },
];

export const TOOLS: readonly Tool[] = [
  {
    id: 'mixer',
    label: 'MIXER',
    title: 'Shape the waveform and mix',
    copy: 'Drag across the waveform to loop a range. Shape tone with MASTER, BASS, MID, HIGH, FILTER, and PAN.',
    docs: '/app/mixer-effects',
  },
  {
    id: 'fx',
    label: 'FX',
    title: 'Add effects in the chain',
    copy: 'Switch EQ, Filter, Drive, and Delay on the active track and shape the live DSP curve in real time.',
    docs: '/app/mixer-effects',
  },
  {
    id: 'keys',
    label: 'KEYS',
    title: 'Play and program keys',
    copy: 'Click cells or press A–H in a repeating piano roll to layer live synth notes over the track.',
    docs: '/app/keys',
  },
  {
    id: 'drums',
    label: 'DRUMS',
    title: 'Program a 16-step beat',
    copy: 'Toggle Kick, Snare, Clap, Hi-Hat, and Perc steps or hit Randomize to layer live drums.',
    docs: '/app/drums',
  },
  {
    id: 'code',
    label: 'CODE',
    title: 'Live code with Strudel',
    copy: 'Switch starter patterns or drag LPF, Drive, and Delay macros synced live to the playing extract.',
    docs: '/app/live-code',
  },
  {
    id: 'rework',
    label: 'REWORK',
    title: 'Rework a selected section',
    copy: 'Loop a range, set Subtle (0%) to Bold (100%) intensity and seam crossfade, then regenerate in Studio.',
    docs: '/app/rework',
  },
];

export const ENGINES: Record<EngineMode, { name: string; steps: number; credits: number }> = {
  fast: { name: 'FAST', steps: 8, credits: 5 },
  master: { name: 'MASTER', steps: 50, credits: 10 },
};

export function stageFromAngle(deg: number): Stage {
  const norm = ((deg % 360) + 360) % 360;
  const idx = Math.min(STAGES.length - 1, Math.floor(norm / 72));
  return STAGES[idx];
}

export function progressFromAngle(deg: number): number {
  const norm = ((deg % 360) + 360) % 360;
  return norm / 360;
}
