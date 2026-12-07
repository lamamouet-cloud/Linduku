import { ThemeConfig } from '../data/themes';

interface ThemeBackgroundProps {
  theme: ThemeConfig;
}

export function ThemeBackground({ theme }: ThemeBackgroundProps) {
  if (theme.patternType === 'savane') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden opacity-[0.06]"
      >
        <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern
              id="savane-motif"
              width="64"
              height="64"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M32 4 L60 32 L32 60 L4 32 Z"
                fill="none"
                stroke="#7C2D12"
                strokeWidth="2"
              />
              <circle cx="32" cy="32" r="6" fill="#B45309" />
              <path
                d="M0 0 L16 16 M64 0 L48 16 M0 64 L16 48 M64 64 L48 48"
                stroke="#7C2D12"
                strokeWidth="1.5"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#savane-motif)" />
        </svg>
      </div>
    );
  }

  if (theme.patternType === 'tropical') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -top-32 -right-32 h-96 w-96 rounded-full bg-emerald-300/25 blur-3xl" />
        <div className="absolute -bottom-32 -left-32 h-96 w-96 rounded-full bg-amber-300/25 blur-3xl" />
      </div>
    );
  }

  if (theme.patternType === 'neon') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute top-0 left-1/4 h-80 w-80 rounded-full bg-cyan-500/12 blur-3xl" />
        <div className="absolute bottom-0 right-1/4 h-80 w-80 rounded-full bg-amber-500/10 blur-3xl" />
      </div>
    );
  }

  if (theme.patternType === 'sombre') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute top-0 inset-x-0 h-64 bg-gradient-to-b from-orange-500/[0.05] to-transparent" />
      </div>
    );
  }

  return null;
}
