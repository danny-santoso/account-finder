// Step 2 of 2: a small text classifier (softmax regression) for wording the rules do not know.
// It trains in the browser in well under a second, from examples.js plus the user's own corrections.
// Nothing it learns leaves the device.
import {applyRules, isReply, tidy} from "./detector.js";
import {EXAMPLES} from "./examples.js";

export const KINDS = ["other", "registered", "verify", "signin", "reset", "changed", "closing", "deleted"];
const SURE = 0.75;     // act on the model's answer
const MAYBE = 0.45;    // ask the user
const OVERRULE = 0.9;  // needed to overrule a wording rule, and only after the user has corrected something

/** Same email, different day: hide digits and the company's own name. */
export function normalise(subject, name = "") {
  let s = tidy(subject).toLowerCase();
  for (const word of [name.toLowerCase(), ...name.toLowerCase().split(/[^\p{L}\p{N}]+/u)])
    if (word.length > 2) s = s.split(word).join(" brandname ");
  return s.replace(/\d+/g, "0").replace(/[^\p{L}\p{N}']+/gu, " ").replace(/(?:brandname ?)+/g, "brandname ").trim();
}

export function features(text) {
  const words = text.split(" ").filter(Boolean), out = new Set();
  words.forEach((w, i) => {
    out.add(w);
    if (w.length > 5) out.add(w.slice(0, 5) + "*"); // delete, deleting and deletion share a stem
    out.add((words[i - 1] ?? "^") + " " + w);
  });
  if (words.length) out.add(words.at(-1) + " $");
  return [...out];
}

export class Model {
  constructor() { this.memory = new Map(); this.taught = 0; this.train([]); }

  /** corrections: [{service, name, subject, kind}] */
  train(corrections) {
    this.memory = new Map(corrections.map(c => [c.service + "|" + normalise(c.subject, c.name), c.kind]));
    this.taught = this.memory.size;
    this.cache = new Map();
    const data = [];
    for (const [kind, list] of Object.entries(EXAMPLES)) for (const s of list) data.push([features(normalise(s)), KINDS.indexOf(kind), 1]);
    for (const c of corrections) data.push([features(normalise(c.subject, c.name)), KINDS.indexOf(c.kind), 4]);
    const n = KINDS.length;
    this.weights = new Map();
    this.bias = new Float64Array(n);
    this.bias[0] = 0.5;
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // fixed seed: same input, same model
    for (let epoch = 0; epoch < 30; epoch++) {
      for (let i = data.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [data[i], data[j]] = [data[j], data[i]]; }
      const rate = 0.35 / (1 + epoch * 0.12);
      for (const [f, target, weight] of data) {
        const p = this.probabilities(f), step = Math.min(1, rate * weight) / Math.sqrt(f.length);
        for (let k = 0; k < n; k++) {
          const g = step * ((k === target ? 1 : 0) - p[k]);
          this.bias[k] += g * 0.05;
          for (const x of f) {
            let w = this.weights.get(x);
            if (!w) this.weights.set(x, w = new Float64Array(n));
            w[k] += g - 0.0004 * rate * w[k];
          }
        }
      }
    }
  }

  probabilities(f) {
    const n = KINDS.length, z = Float64Array.from(this.bias), scale = 2 / Math.sqrt(f.length || 1);
    for (const x of f) { const w = this.weights.get(x); if (w) for (let k = 0; k < n; k++) z[k] += w[k] * scale; }
    const top = Math.max(...z);
    let sum = 0;
    for (let k = 0; k < n; k++) sum += z[k] = Math.exp(z[k] - top);
    return z.map(v => v / sum);
  }

  /** Model only: {kind, p} */
  guess(subject, name) {
    const p = this.probabilities(features(normalise(subject, name)));
    const k = p.indexOf(Math.max(...p));
    return {kind: KINDS[k], p: p[k]};
  }

  /** Final answer: {kind, by: "you"|"rule"|"model"|"unsure"|"none", guess, p} */
  classify(subject, service, name) {
    const key = service + "|" + normalise(subject, name);
    if (this.memory.has(key)) return {kind: this.memory.get(key), by: "you", p: 1};
    const id = name + "|" + subject;
    let r = this.cache.get(id);
    if (!r) this.cache.set(id, r = this.decide(subject, name));
    return r;
  }

  decide(subject, name) {
    if (!tidy(subject) || isReply(subject)) return {kind: "other", by: "none", p: 1};
    const rule = applyRules(subject), g = this.guess(subject, name);
    if (rule !== "other") {
      if (this.taught && g.kind !== rule && g.p >= OVERRULE) return {kind: g.kind, by: "model", p: g.p};
      return {kind: rule, by: "rule", p: 1};
    }
    if (g.kind === "other") return {kind: "other", by: "none", p: g.p};
    if (g.p >= SURE) return {kind: g.kind, by: "model", p: g.p};
    if (g.p >= MAYBE) return {kind: "unsure", by: "unsure", guess: g.kind, p: g.p};
    return {kind: "other", by: "none", p: 1 - g.p};
  }
}
