import React from 'react';
import type { TranslationEngine } from './types';

interface IconProps {
  size?: number;
}

export const MicrosoftIcon: React.FC<IconProps> = ({ size = 18 }) => (
  <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
    <rect x="2" y="2" width="7.3" height="7.3" rx="0.9" fill="#f25022" />
    <rect x="10.7" y="2" width="7.3" height="7.3" rx="0.9" fill="#7fba00" />
    <rect x="2" y="10.7" width="7.3" height="7.3" rx="0.9" fill="#00a4ef" />
    <rect x="10.7" y="10.7" width="7.3" height="7.3" rx="0.9" fill="#ffb900" />
  </svg>
);

export const GoogleIcon: React.FC<IconProps> = ({ size = 18 }) => (
  <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
    <rect
      x="8.2"
      y="5.6"
      width="9.6"
      height="11.2"
      rx="1.8"
      fill="#e2e8f0"
      stroke="#94a3b8"
      strokeWidth="0.7"
    />
    <path d="M2.2 3.2h9.8l-1.9 11.2H2.2z" fill="#4285f4" />
    <text
      x="4.1"
      y="10.9"
      fill="#ffffff"
      fontSize="7"
      fontWeight="700"
      fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
    >
      G
    </text>
    <text
      x="10.4"
      y="13.8"
      fill="#475569"
      fontSize="6.4"
      fontWeight="600"
      fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
    >
      文
    </text>
  </svg>
);

export const AiIcon: React.FC<IconProps> = ({ size = 18 }) => (
  <svg viewBox="0 0 20 20" width={size} height={size} fill="none" aria-hidden="true">
    <path
      d="M10 2l2.1 5.4L17.5 9.5l-5.4 2.1L10 17l-2.1-5.4L2.5 9.5l5.4-2.1L10 2z"
      fill="#f45b78"
    />
  </svg>
);

export const EngineBadgeIcon: React.FC<{ engine: TranslationEngine; size?: number }> = ({
  engine,
  size = 24,
}) => {
  const innerSize = Math.round(size * 0.72);
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: '9999px',
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        boxShadow: '0 1px 2px rgba(15, 23, 42, 0.06)',
      }}
    >
      {engine === 'microsoft' && <MicrosoftIcon size={innerSize} />}
      {engine === 'google' && <GoogleIcon size={innerSize} />}
      {engine === 'ai' && <AiIcon size={innerSize} />}
    </span>
  );
};
