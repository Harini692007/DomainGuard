import type { MutableRefObject } from 'react';
import type { ThemeMode } from '../types/domainguard';

interface IridescentHelixProps {
  theme?: ThemeMode;
  scrollProgressRef?: MutableRefObject<number>;
}

/**
 * Ambient animated background with slow, soft drifting shapes
 * in light green and light blue layered gently over Sand (#F5E6C8).
 */
export function IridescentHelix(_props: IridescentHelixProps) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-sand"
    >
      {/* Top-left soft light green organic shape */}
      <div
        className="animate-dg-drift-a absolute -left-24 -top-24 h-[48vmax] w-[48vmax] rounded-[46%_54%_62%_38%/44%_48%_52%_56%] opacity-75 blur-[64px]"
        style={{
          background:
            'radial-gradient(circle at 40% 40%, rgba(129, 199, 132, 0.55) 0%, rgba(46, 125, 50, 0.16) 52%, transparent 76%)',
        }}
      />

      {/* Right-center soft light blue organic shape */}
      <div
        className="animate-dg-drift-b absolute -right-28 top-[10%] h-[52vmax] w-[52vmax] rounded-[58%_42%_48%_52%/52%_58%_42%_48%] opacity-75 blur-[72px]"
        style={{
          background:
            'radial-gradient(circle at 58% 45%, rgba(129, 212, 250, 0.56) 0%, rgba(2, 119, 189, 0.18) 54%, transparent 78%)',
        }}
      />

      {/* Bottom-left soft breeze blue organic shape */}
      <div
        className="animate-dg-drift-c absolute -bottom-32 left-[14%] h-[44vmax] w-[44vmax] rounded-[52%_48%_38%_62%/48%_56%_44%_52%] opacity-65 blur-[68px]"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, rgba(179, 229, 252, 0.58) 0%, rgba(2, 119, 189, 0.12) 55%, transparent 78%)',
        }}
      />

      {/* Bottom-right soft sage green organic shape */}
      <div
        className="animate-dg-drift-a absolute -bottom-24 -right-20 h-[40vmax] w-[40vmax] rounded-[42%_58%_54%_46%/58%_42%_58%_42%] opacity-65 blur-[64px]"
        style={{
          background:
            'radial-gradient(circle at 48% 52%, rgba(165, 214, 167, 0.58) 0%, rgba(46, 125, 50, 0.14) 55%, transparent 78%)',
          animationDelay: '-11s',
        }}
      />

      {/* Subtle drifting translucent geometric arcs for quiet structure */}
      <svg
        className="animate-dg-drift-b absolute inset-0 h-full w-full opacity-[0.18]"
        viewBox="0 0 1440 900"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        style={{ animationDuration: '40s' }}
      >
        <circle cx="240" cy="210" r="240" stroke="#2E7D32" strokeWidth="1.5" />
        <circle cx="1220" cy="680" r="300" stroke="#0277BD" strokeWidth="1.5" />
        <path
          d="M-80 620 C 320 460, 680 760, 1520 380"
          stroke="#0277BD"
          strokeWidth="1.25"
        />
        <path
          d="M-60 280 C 420 420, 860 120, 1500 290"
          stroke="#2E7D32"
          strokeWidth="1.25"
        />
      </svg>
    </div>
  );
}
