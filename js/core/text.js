// Shared typed-text input (letters, numbers, symbols). One source for all panels.
// When nobody has typed for a while, a sample phrase is typed so the work can be seen without input;
// the interface says when that is happening.
const SAMPLES = ['THE SAME WORLD', 'A VOICE IN BLUE', 'EVERY MIND PAINTS DIFFERENTLY', 'WHAT COLOUR IS YOUR NAME', '7 DAYS 12 MONTHS 365', 'LISTEN WITH YOUR EYES'];

export class TextSource {
  constructor() { this.recent = 'SYNESTHESIA'; this.events = []; this.lastUser = -99; this.auto = true; this.ai = 0; this.ci = 0; this.next = 1; this.version = 0; this.word = 'SYNESTHESIA'; this.t = 0; }
  type(ch, user = true) {
    ch = ch.toUpperCase();
    if (user) this.lastUser = this.t;
    if (ch === ' ' || ch === 'ENTER') { this.word = ''; this.version++; return; }
    if (ch === 'BACKSPACE') { this.word = this.word.slice(0, -1); this.version++; return; }
    if (ch.length !== 1) return;
    this.recent = (this.recent + ch).slice(-40);
    this.word = (this.word + ch).slice(-14);
    this.events.push({ ch, t: this.t, user });
    if (this.events.length > 16) this.events.shift();
    this.version++;
  }
  get autoTyping() { return this.auto && this.t - this.lastUser > 10; }
  update(t) {
    this.t = t;
    if (!this.autoTyping || t < this.next) return;
    const s = SAMPLES[this.ai % SAMPLES.length];
    if (this.ci < s.length) { this.type(s[this.ci++], false); this.next = t + .16 + Math.random() * .18; }
    else { this.ai++; this.ci = 0; this.next = t + 2.4; this.word = ''; this.version++; }
  }
}
