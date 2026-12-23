// Counts for this tab only. Questions and answers are never stored.
const KEY = 'mowred.session.v1';
const blank = () => ({ contained: 0, escalated: 0, refused: 0, helpful: 0, unhelpful: 0, times: [] });

let memory = blank();
let storage = null;
try {
  storage = window.sessionStorage;
  const saved = JSON.parse(storage.getItem(KEY) ?? 'null');
  if (saved && Array.isArray(saved.times)) memory = { ...blank(), ...saved };
} catch { storage = null; }

function save() {
  try { storage?.setItem(KEY, JSON.stringify(memory)); } catch { storage = null; }
}

// A clarifying question or a greeting is not a finished interaction, so it is not counted.
export function recordOutcome(kind) {
  if (kind === 'clarify' || kind === 'welcome') return;
  memory[kind === 'escalate' ? 'escalated' : kind === 'refuse' ? 'refused' : 'contained'] += 1;
  save();
}

export function recordTime(ms) {
  memory.times = [...memory.times, Math.max(1, Math.round(ms))].slice(-200);
  save();
}

// One vote per answer. Voting again replaces the first vote.
export function recordVote(vote, previous) {
  if (previous) memory[previous] -= 1;
  memory[vote] += 1;
  save();
}

export function resetSession() {
  memory = blank();
  save();
}

export function nearestRank(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

export function sessionFigures() {
  const done = memory.contained + memory.escalated + memory.refused;
  return {
    done, contained: memory.contained, escalated: memory.escalated, refused: memory.refused,
    helpful: memory.helpful, votes: memory.helpful + memory.unhelpful,
    timed: memory.times.length, p50: nearestRank(memory.times, 50), p95: nearestRank(memory.times, 95),
  };
}
