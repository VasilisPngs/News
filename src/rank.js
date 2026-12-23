const DECAY = 0.97;
const SAME_STORY = 0.956;
const STOP = new Set(
  "και του της των τον την στο στη στην στον στα στις στους από για με που ένα μια μία ειδήσεις νέα μετά πριν είναι θα δεν ότι πως όπως αυτό αυτή ποιος ποια ποιο έχει έχουν ήταν the and for with from that this into over after about what when where how are was were has have will its new news says said video photos live update"
    .split(" ")
    .map((word) => fold(word))
);

function fold(word) {
  return word.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ς/g, "σ");
}

export function quantize(values) {
  let max = 0;
  for (const value of values) max = Math.max(max, Math.abs(value));
  const scale = max > 0 ? 127 / max : 0;
  return Int8Array.from(values, (value) => Math.round(value * scale));
}

const toBase64 = (view) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength).toBase64();

export const encodeVector = (vector) => toBase64(vector);

export const decodeVector = (text) => (text ? new Int8Array(Uint8Array.fromBase64(text).buffer) : null);

export const encodeProfile = (profile) => toBase64(profile);

export const decodeProfile = (text) => (text ? new Float32Array(Uint8Array.fromBase64(text).buffer) : null);

const invLengths = new WeakMap();

function squaresInt(vector) {
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let index = 0;
  const limit = vector.length - 3;
  for (; index < limit; index += 4) {
    const v0 = vector[index];
    const v1 = vector[index + 1];
    const v2 = vector[index + 2];
    const v3 = vector[index + 3];
    s0 = (s0 + v0 * v0) | 0;
    s1 = (s1 + v1 * v1) | 0;
    s2 = (s2 + v2 * v2) | 0;
    s3 = (s3 + v3 * v3) | 0;
  }
  let sum = (s0 + s1 + s2 + s3) | 0;
  for (; index < vector.length; index += 1) sum = (sum + vector[index] * vector[index]) | 0;
  return sum;
}

function squares(vector) {
  if (vector instanceof Int8Array) return squaresInt(vector);
  let sum = 0;
  for (let index = 0; index < vector.length; index += 1) sum += vector[index] * vector[index];
  return sum;
}

export function invLength(vector) {
  const sum = squares(vector);
  return sum ? 1 / Math.sqrt(sum) : 0;
}

function cachedInvLength(vector) {
  return invLengths.getOrInsertComputed(vector, invLength);
}

function dot(a, b) {
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let index = 0;
  const limit = a.length - 3;
  for (; index < limit; index += 4) {
    s0 = (s0 + a[index] * b[index]) | 0;
    s1 = (s1 + a[index + 1] * b[index + 1]) | 0;
    s2 = (s2 + a[index + 2] * b[index + 2]) | 0;
    s3 = (s3 + a[index + 3] * b[index + 3]) | 0;
  }
  let sum = (s0 + s1 + s2 + s3) | 0;
  for (; index < a.length; index += 1) sum = (sum + a[index] * b[index]) | 0;
  return sum;
}

function similarity(a, invA, b, invB) {
  if (!a || !b || a.length !== b.length || !invA || !invB) return 0;
  if (a instanceof Int8Array && b instanceof Int8Array) return dot(a, b) * invA * invB;
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) sum += a[index] * b[index];
  return sum * invA * invB;
}

export function learn(profile, vector, weight) {
  const norm = Math.sqrt(squares(vector)) || 1;
  const next = new Float32Array(vector.length);
  for (let index = 0; index < vector.length; index += 1) next[index] = (profile && profile.length === vector.length ? profile[index] * DECAY : 0) + (weight * vector[index]) / norm;
  return next;
}

export function affinity(vector, profile, topics) {
  const own = vector ? invLength(vector) : 0;
  let topical = 0;
  for (const topic of topics) topical = Math.max(topical, similarity(vector, own, topic, cachedInvLength(topic)));
  return profile ? 0.5 * similarity(vector, own, profile, cachedInvLength(profile)) + 0.5 * topical : topical;
}

export function tokens(title) {
  const words = fold(title)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3 && !STOP.has(word))
    .map((word) => word.slice(0, 6));
  return [...new Set(words)].slice(0, 16);
}

export function grouper(recent) {
  const members = recent.map(({ story, vector, inv }) => ({ story, vector, inv: inv ?? invLength(vector) }));
  return (id, vector) => {
    const inv = invLength(vector);
    let story = id;
    let closest = SAME_STORY;
    for (const member of members) {
      if (member.vector.length !== vector.length) continue;
      const value = dot(vector, member.vector) * inv * member.inv;
      if (value >= closest) {
        closest = value;
        story = member.story;
      }
    }
    members.push({ story, vector, inv });
    return story;
  };
}
