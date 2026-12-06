/**
 * Sons de celebração gerados no próprio navegador (Web Audio, sem arquivos):
 *  - fanfarra de vitória para os pop-ups de venda;
 *  - "Parabéns pra você" instrumental (timbre de piano suave) para o pop-up de aniversário.
 * Navegadores só liberam áudio depois de um toque na página; se ainda estiver bloqueado, o som
 * começa no primeiro toque/tecla (ou imediatamente, quando já houve interação).
 */

type Note = { freq: number; start: number; dur: number; gain?: number };

const NOTE_INDEX: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const hz = (name: string) => {
  const octave = Number(name.slice(-1));
  const semitone = NOTE_INDEX[name[0]] + (octave - 4) * 12 - 9; // distância até o A4
  return 440 * 2 ** (semitone / 12);
};

let sharedContext: AudioContext | null = null;
function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedContext || sharedContext.state === "closed") sharedContext = new Ctor();
  return sharedContext;
}

/** Toca as notas; devolve uma função que interrompe o som (ao fechar o pop-up). */
function play(notes: Note[], timbre: "piano" | "fanfare", master = 0.5): () => void {
  const context = getContext();
  if (!context) return () => {};
  let stopped = false;
  const nodes: OscillatorNode[] = [];
  const bus = context.createGain();
  bus.gain.value = master;
  bus.connect(context.destination);

  const schedule = () => {
    if (stopped) return;
    const base = context.currentTime + 0.05;
    for (const note of notes) {
      const peak = (note.gain ?? 1) * (timbre === "piano" ? 0.5 : 0.38);
      const at = base + note.start;
      const harmonics = timbre === "piano" ? [[1, "triangle", 1], [2, "sine", 0.35], [3, "sine", 0.12]] as const : [[1, "sawtooth", 0.55], [2, "square", 0.18], [0.5, "triangle", 0.4]] as const;
      for (const [mult, type, level] of harmonics) {
        const osc = context.createOscillator();
        const env = context.createGain();
        osc.type = type;
        osc.frequency.value = note.freq * mult;
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(peak * level, at + 0.012);
        env.gain.exponentialRampToValueAtTime(peak * level * (timbre === "piano" ? 0.45 : 0.7), at + Math.min(0.12, note.dur * 0.4));
        env.gain.exponentialRampToValueAtTime(0.0001, at + note.dur + (timbre === "piano" ? 0.55 : 0.35));
        osc.connect(env).connect(bus);
        osc.start(at);
        osc.stop(at + note.dur + 0.7);
        nodes.push(osc);
      }
    }
  };

  const begin = () => {
    if (stopped) return;
    void context.resume().then(schedule, schedule);
  };

  if (context.state === "running") {
    schedule();
  } else {
    // Ainda bloqueado: tenta liberar agora e, se não der, no primeiro gesto do usuário.
    let started = false;
    const go = () => {
      if (started || stopped) return;
      started = true;
      cleanup();
      begin();
    };
    const events = ["pointerdown", "keydown", "touchstart"] as const;
    const cleanup = () => events.forEach((name) => window.removeEventListener(name, go, true));
    events.forEach((name) => window.addEventListener(name, go, true));
    void context.resume().then(() => { if (context.state === "running") go(); }).catch(() => {});
  }

  return () => {
    stopped = true;
    try {
      bus.gain.cancelScheduledValues(context.currentTime);
      bus.gain.setTargetAtTime(0.0001, context.currentTime, 0.05);
      window.setTimeout(() => { nodes.forEach((osc) => { try { osc.stop(); } catch { /* já parou */ } }); bus.disconnect(); }, 400);
    } catch { /* contexto já encerrado */ }
  };
}

/** Fanfarra curta e triunfante (aprox. 3 s). */
export function playVictorySound(): () => void {
  const q = 0.16;
  const notes: Note[] = [
    { freq: hz("G4"), start: 0, dur: q },
    { freq: hz("C5"), start: q, dur: q },
    { freq: hz("E5"), start: q * 2, dur: q },
    { freq: hz("G5"), start: q * 3, dur: q * 1.4 },
    { freq: hz("E5"), start: q * 4.4, dur: q * 0.7, gain: 0.8 },
    { freq: hz("G5"), start: q * 5.1, dur: q * 0.7, gain: 0.85 },
    { freq: hz("C6"), start: q * 5.8, dur: 1.5 },
    // acorde final
    { freq: hz("C5"), start: q * 5.8, dur: 1.5, gain: 0.7 },
    { freq: hz("E5"), start: q * 5.8, dur: 1.5, gain: 0.7 },
    { freq: hz("G5"), start: q * 5.8, dur: 1.5, gain: 0.7 },
    // brilho agudo
    { freq: hz("E6"), start: q * 6.6, dur: 0.5, gain: 0.45 },
    { freq: hz("G6"), start: q * 7.3, dur: 0.7, gain: 0.4 },
  ];
  return play(notes, "fanfare", 0.45);
}

/** "Parabéns pra você" clássico, instrumental, em Dó maior. */
export function playBirthdaySong(): () => void {
  const beat = 0.5;
  const tune: Array<[string, number]> = [
    ["G4", 0.75], ["G4", 0.25], ["A4", 1], ["G4", 1], ["C5", 1], ["B4", 2],
    ["G4", 0.75], ["G4", 0.25], ["A4", 1], ["G4", 1], ["D5", 1], ["C5", 2],
    ["G4", 0.75], ["G4", 0.25], ["G5", 1], ["E5", 1], ["C5", 1], ["B4", 1], ["A4", 1],
    ["F5", 0.75], ["F5", 0.25], ["E5", 1], ["C5", 1], ["D5", 1], ["C5", 2.5],
  ];
  const notes: Note[] = [];
  let at = 0;
  for (const [name, beats] of tune) {
    notes.push({ freq: hz(name), start: at * beat, dur: beats * beat * 0.95 });
    at += beats;
  }
  // acompanhamento suave (tônica / dominante / subdominante) no início de cada compasso
  const bass: Array<[string, number, number]> = [
    ["C3", 0, 3], ["G3", 3, 3], ["G3", 6, 3], ["C3", 9, 3], ["C3", 12, 3], ["C3", 15, 2], ["F3", 17, 3], ["C3", 20, 3], ["G3", 23, 1.5],
  ];
  for (const [name, startBeat, beats] of bass) notes.push({ freq: hz(name), start: startBeat * beat, dur: beats * beat * 0.9, gain: 0.45 });
  return play(notes, "piano", 0.55);
}
