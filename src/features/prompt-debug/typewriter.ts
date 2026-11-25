export interface Typewriter { shown: string; pending: string }

export const emptyTypewriter = (): Typewriter => ({ shown: '', pending: '' });

export function enqueue(state: Typewriter, text: string): Typewriter {
  return { ...state, pending: state.pending + text };
}

export function step(state: Typewriter): Typewriter {
  if (!state.pending) return state;
  const characters = Array.from(state.pending);
  const count = Math.max(2, Math.ceil(characters.length / 8));
  return { shown: state.shown + characters.slice(0, count).join(''), pending: characters.slice(count).join('') };
}

export function flush(state: Typewriter): Typewriter {
  return { shown: state.shown + state.pending, pending: '' };
}

export const formatSeconds = (ms: number) => `${(ms / 1000).toFixed(2)}s`;
