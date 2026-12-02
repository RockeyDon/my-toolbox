const gearPath = Array.from({ length: 8 }, (_, index) => {
  const angle = (index * Math.PI) / 4;
  const point = (offset: number, radius: number) => `${(12 + radius * Math.cos(angle + offset)).toFixed(2)} ${(12 + radius * Math.sin(angle + offset)).toFixed(2)}`;
  return `${index ? 'L' : 'M'}${point(-0.2, 10)} L${point(0.2, 10)} L${point(0.36, 7.4)} L${point(Math.PI / 4 - 0.36, 7.4)}`;
}).join(' ') + ' Z';

export const iconPaths = {
  sun: ['M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', 'M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5'],
  moon: ['M20.8 13.3A9 9 0 0 1 10.7 3.2 9 9 0 1 0 20.8 13.3Z'],
  monitor: ['M3 4h18v13H3Z', 'M12 17v4M8 21h8'],
  copy: ['M9 9h12v12H9z', 'M5 15H3V3h12v2'],
  save: ['M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2Z', 'M7 3v6h10V3M7 21v-8h10v8'],
  export: ['M12 3v12m-5-5 5 5 5-5', 'M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5'],
  send: ['m22 2-7 20-4-9-9-4Z', 'M22 2 11 13'],
  check: ['m5 12 4 4L19 6'],
  close: ['m6 6 12 12M6 18 18 6'],
  edit: ['m16 3 5 5-12 12-6 1 1-6Z', 'm14 5 5 5'],
  trash: ['M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7'],
  clear: ['m15 3 6 6-9 9-6-6Z', 'm6 12-4 7 3 3 7-4M15 15l-6-6M16 21h6'],
  plus: ['M12 5v14M5 12h14'],
  select: ['M8 4H4v4M16 4h4v4M20 16v4h-4M8 20H4v-4', 'm8 12 3 3 5-6'],
  search: ['M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z', 'm15 15 6 6'],
  settings: [gearPath, 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'],
  eye: ['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'],
  eyeOff: ['m3 3 18 18', 'M6 6.5A18 18 0 0 0 2 12s4 7 10 7a12 12 0 0 0 5.5-1.5M10 5.2c.7-.1 1.3-.2 2-.2 6 0 10 7 10 7a20 20 0 0 1-3 3.7'],
  chevronDown: ['m6 9 6 6 6-6'],
  chevronRight: ['m9 6 6 6-6 6'],
  chevronLeft: ['m15 6-6 6 6 6'],
  arrowUp: ['M12 20V4m-6 6 6-6 6 6'],
  arrowDown: ['M12 4v16m-6-6 6 6 6-6'],
  more: ['M5 12h.01M12 12h.01M19 12h.01'],
  grip: ['M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01'],
  todo: ['M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z'],
  note: ['M4 6h16M4 12h16M4 18h12'],
  ask: ['M8 8a4 4 0 0 1 8 0c0 3-4 3-4 6M12 19h.01'],
  play: ['m8 4 13 8-13 8Z'],
  stop: ['M5 5h14v14H5z'],
  loader: ['M20 12a8 8 0 1 1-8-8'],
  code: ['M9 3H7v6l-3 3 3 3v6h2M15 3h2v6l3 3-3 3v6h-2'],
  terminal: ['m4 6 6 6-6 6M13 18h7'],
  bug: ['M9 7V6a3 3 0 0 1 6 0v1M7 7h10v9a5 5 0 0 1-10 0Z', 'M12 10v11M3 9l4 2M17 11l4-2M3 15h4M17 15h4M3 21l4-3M17 18l4 3'],
  list: ['m3 6 2 2 3-4M11 6h10M3 12h4M11 12h10M3 18h4M11 18h10'],
} as const;

export type IconName = keyof typeof iconPaths;
