export function createSound(window) {
  const AudioContext = window?.AudioContext || window?.webkitAudioContext;
  let context = null;
  let stepClock = 0;
  let alternate = false;

  function tone(frequency, duration, volume, type = 'sine', delay = 0, endFrequency = frequency) {
    if (!context) return;
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.015, duration / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  function resume() {
    if (!AudioContext) return;
    context ??= new AudioContext();
    if (context.state === 'suspended') context.resume().catch(() => {});
  }

  function cue(name) {
    if (!context) return;
    if (name === 'ink') {
      tone(175, 0.1, 0.046, 'triangle', 0, 39);
      tone(820, 0.045, 0.009, 'sawtooth', 0, 95);
    } else if (name === 'exam-ink-launch') {
      tone(154, .084, .043, 'triangle', 0, 45);
      tone(790, .036, .014, 'sawtooth', 0, 225);
      tone(1270, .022, .008, 'sine', .048, 720);
    } else if (name === 'exam-dodge') {
      tone(475, .115, .017, 'triangle', 0, 147);
      tone(980, .078, .009, 'sine', .023, 380);
    } else if (name === 'exam-counter') {
      tone(625, .18, .029, 'sine', 0, 780);
      tone(941, .16, .014, 'triangle', .035, 1194);
    } else if (name === 'exam-impact') {
      tone(85, .48, .080, 'sine', 0, 29);
      tone(149, .21, .031, 'triangle', .019, 47);
      tone(765, .12, .011, 'sawtooth', .036, 103);
    } else if (name === 'blot') {
      tone(620, 1.2, 0.042, 'triangle', 0, 42);
      tone(83, 1.4, 0.08, 'sine', 0.18, 30);
    } else if (name === 'step') {
      alternate = !alternate;
      tone(alternate ? 92 : 78, 0.075, 0.025, 'sine', 0, 45);
    } else if (name === 'patrol') {
      for (let i = 0; i < 4; i++) tone(82 - i * 4, 0.12, 0.04, 'sine', i * 0.28, 42);
    } else if (name === 'alert') {
      tone(520, 0.11, 0.025, 'square', 0, 390);
      tone(440, 0.13, 0.02, 'square', 0.14, 330);
    } else if (name === 'paper') {
      tone(620, 0.07, 0.018, 'triangle', 0, 940);
    } else if (name === 'cut') {
      tone(1300, 0.055, 0.012, 'sawtooth', 0, 380);
      tone(900, 0.045, 0.009, 'sawtooth', 0.07, 260);
    } else if (name === 'gate') {
      tone(130, 0.65, 0.025, 'sawtooth', 0, 48);
    } else if (name === 'bell') {
      tone(660, 0.7, 0.025, 'sine');
      tone(990, 0.85, 0.012, 'sine', 0.06);
    } else if (name === 'success') {
      [523, 659, 784].forEach((note, i) => tone(note, 0.45, 0.025, 'triangle', i * 0.13));
    }
  }

  function update(dt, speed, running) {
    if (speed < 0.5) {
      stepClock = 0;
      return;
    }
    stepClock -= dt;
    if (stepClock <= 0) {
      cue('step');
      stepClock = running ? 0.31 : 0.47;
    }
  }

  return { resume, cue, update };
}
