export interface AccentStyle {
  dot: string;
  badge: string;
  border: string;
  text: string;
  softBg: string;
  ring: string;
}

const STYLES: Record<string, AccentStyle> = {
  emerald: {
    dot: 'bg-emerald-400',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    border: 'border-emerald-500/30',
    text: 'text-emerald-300',
    softBg: 'bg-emerald-500/10',
    ring: 'ring-emerald-500/40'
  },
  violet: {
    dot: 'bg-violet-400',
    badge: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    border: 'border-violet-500/30',
    text: 'text-violet-300',
    softBg: 'bg-violet-500/10',
    ring: 'ring-violet-500/40'
  },
  amber: {
    dot: 'bg-amber-400',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    border: 'border-amber-500/30',
    text: 'text-amber-300',
    softBg: 'bg-amber-500/10',
    ring: 'ring-amber-500/40'
  },
  orange: {
    dot: 'bg-orange-400',
    badge: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    border: 'border-orange-500/30',
    text: 'text-orange-300',
    softBg: 'bg-orange-500/10',
    ring: 'ring-orange-500/40'
  },
  sky: {
    dot: 'bg-sky-400',
    badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    border: 'border-sky-500/30',
    text: 'text-sky-300',
    softBg: 'bg-sky-500/10',
    ring: 'ring-sky-500/40'
  },
  blue: {
    dot: 'bg-blue-400',
    badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    border: 'border-blue-500/30',
    text: 'text-blue-300',
    softBg: 'bg-blue-500/10',
    ring: 'ring-blue-500/40'
  },
  rose: {
    dot: 'bg-rose-400',
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    border: 'border-rose-500/30',
    text: 'text-rose-300',
    softBg: 'bg-rose-500/10',
    ring: 'ring-rose-500/40'
  },
  pink: {
    dot: 'bg-pink-400',
    badge: 'bg-pink-500/15 text-pink-300 border-pink-500/30',
    border: 'border-pink-500/30',
    text: 'text-pink-300',
    softBg: 'bg-pink-500/10',
    ring: 'ring-pink-500/40'
  },
  cyan: {
    dot: 'bg-cyan-400',
    badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    border: 'border-cyan-500/30',
    text: 'text-cyan-300',
    softBg: 'bg-cyan-500/10',
    ring: 'ring-cyan-500/40'
  },
  indigo: {
    dot: 'bg-indigo-400',
    badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    border: 'border-indigo-500/30',
    text: 'text-indigo-300',
    softBg: 'bg-indigo-500/10',
    ring: 'ring-indigo-500/40'
  },
  purple: {
    dot: 'bg-purple-400',
    badge: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    border: 'border-purple-500/30',
    text: 'text-purple-300',
    softBg: 'bg-purple-500/10',
    ring: 'ring-purple-500/40'
  },
  teal: {
    dot: 'bg-teal-400',
    badge: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
    border: 'border-teal-500/30',
    text: 'text-teal-300',
    softBg: 'bg-teal-500/10',
    ring: 'ring-teal-500/40'
  },
  zinc: {
    dot: 'bg-zinc-400',
    badge: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
    border: 'border-zinc-500/30',
    text: 'text-zinc-300',
    softBg: 'bg-zinc-500/10',
    ring: 'ring-zinc-500/40'
  }
};

export function getAccent(color?: string): AccentStyle {
  return STYLES[color || 'sky'] || STYLES.sky;
}
