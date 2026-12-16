// Inline SVG icons (stroke-based, currentColor).
const svg = (body: string, vb = '0 0 24 24') =>
  `<svg viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  boot: svg('<path d="M7 3h6v7l6 3.5c1.3.8 2 1.8 2 3.5v2H5l-1-4 3-1z"/><path d="M4 19h17"/>'),
  drop: svg('<path d="M12 3c3.5 4.4 6 7.7 6 10.7A6 6 0 0 1 6 13.7C6 10.7 8.5 7.4 12 3z"/>'),
  bolt: svg('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
  plate: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>'),
  flag: svg('<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>'),
  carry: svg('<circle cx="9" cy="5" r="2"/><path d="M9 8v6l-2 7M9 14l3 7"/><path d="M6 10l3-2 3 2"/><path d="M12 6c2 0 6 1 8 3"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  run: svg('<circle cx="14" cy="4" r="2"/><path d="M5 20l4-5 3 2 2-5 4 2"/><path d="M9 11l3-4 4 1"/>'),
  tape: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M20 12h3"/>'),
  pause: svg('<path d="M8 5v14M16 5v14"/>'),
  sound: svg('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>'),
  mute: svg('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/>'),
  arrow: svg('<path d="M12 3l7 18-7-4-7 4z" fill="currentColor"/>'),
  share: svg('<path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 13v7h14v-7"/>'),
  download: svg('<path d="M12 3v13M7 11l5 5 5-5"/><path d="M5 21h14"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  heat: svg('<path d="M12 22c4 0 7-2.8 7-7 0-4-3-6-4-9-1 2-2 3-3 3 0-2-1-4-3-6-1 4-4 7-4 12 0 4.2 3 7 7 7z"/>'),
};
