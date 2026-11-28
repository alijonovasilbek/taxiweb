import React from 'react';

/** Chortoq taxi belgisi: chorak doiralar + "D" va nuqta (69x69 birlik) */
export function Mark({ size = 34, color = '#b02a52', dot = '#fff' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 69 69" aria-hidden="true">
      <path d="M0 32A32 32 0 0 1 32 0V32Z" fill={color} />
      <path d="M37 0H53A16 16 0 0 1 53 32H37Z" fill={color} />
      <path d="M0 37H32V69A32 32 0 0 1 0 37Z" fill={color} />
      <circle cx="53.5" cy="53.5" r="9.5" fill={dot} />
    </svg>
  );
}

/** Ilova ikonkasi: qora plitkada belgi */
export function LogoTile({ size = 56 }) {
  return (
    <span style={{ width: size, height: size, borderRadius: size * 0.26, background: '#101114', display: 'inline-flex',
      alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 24px rgba(16,17,20,.25)' }}>
      <Mark size={size * 0.56} />
    </span>
  );
}
