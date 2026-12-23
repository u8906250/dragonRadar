/**
 * 播放行程時在雷達上走的（plan-play.ts）：小車、走路的小人、飛機、船。中心在 0,0，螢幕像素、大約 34 px 寬，
 * 車、人、船往右看（往左走時整個翻過來），飛機頭朝上（照方向轉）
 */
export const MOVER_SVG = {
  car: `<ellipse class="mv-shadow" cx="0" cy="9.5" rx="15" ry="2.4"/><g class="mv-bob"><path class="mv-body" d="M-16 6.5V0.5C-16 -1.6 -14.6 -2.6 -12.6 -2.9L-8.4 -8.6C-7.6 -9.6 -6.6 -10 -5.4 -10H2.6C3.8 -10 4.8 -9.5 5.6 -8.6L10 -3.2L13.6 -2.3C15.3 -1.8 16 -0.8 16 0.8V6.5Z"/><path class="mv-glass" d="M-9.4 -3.2L-6 -7.8H-2V-3.2ZM0 -3.2V-7.8H2.8L6.8 -3.2Z"/><circle class="mv-lamp" cx="14" cy="1" r="1.5"/></g><circle class="mv-tyre" cx="-8.8" cy="6.6" r="3.6"/><circle class="mv-tyre" cx="8.8" cy="6.6" r="3.6"/><circle class="mv-hub" cx="-8.8" cy="6.6" r="1.4"/><circle class="mv-hub" cx="8.8" cy="6.6" r="1.4"/>`,
  walk: `<ellipse class="mv-shadow" cx="0" cy="12.5" rx="8" ry="2"/><g class="mv-bob"><path class="mv-limb back mv-leg-a" d="M0 3L-1 11.5H1.6"/><path class="mv-limb mv-leg-b" d="M0 3L-1 11.5H1.6"/><path class="mv-shirt" d="M-4 4.4L-3.4 -3.4C-3.2 -5 -2 -5.8 0 -5.8S3.2 -5 3.4 -3.4L4 4.4Z"/><rect class="mv-pack" x="-7" y="-4.6" width="4.6" height="7" rx="2"/><path class="mv-limb arm mv-arm" d="M0.4 -3.2L2.6 2.4"/><circle class="mv-face" cx="0.6" cy="-10" r="4.4"/><path class="mv-cap" d="M-4 -10.4C-4 -13.4 -2 -15 0.4 -15S4.8 -13.4 5 -11.4H8.2C8.6 -10.4 8 -10 7.2 -10Z"/></g>`,
  plane: `<path class="mv-body" d="M0 -16C2 -16 2.8 -13 2.8 -10.4V-4.4L15 3.6V7.4L2.8 3.8V10L6.6 13V15.6L0 13.8L-6.6 15.6V13L-2.8 10V3.8L-15 7.4V3.6L-2.8 -4.4V-10.4C-2.8 -13 -2 -16 0 -16Z"/><path class="mv-glass" d="M-1.5 -12.2C-1 -13.8 1 -13.8 1.5 -12.2V-10.6H-1.5Z"/>`,
  ship: `<g class="mv-bob"><path class="mv-body" d="M-16 2H16L12 9.5C11.6 10.2 11 10.5 10.2 10.5H-10.6C-11.4 10.5 -12 10.2 -12.4 9.5Z"/><path class="mv-deck" d="M-10 2V-4H8L10 2ZM-6 -4V-9H2V-4Z"/><path class="mv-glass" d="M-7.6 -2.4H-5V-0.2H-7.6ZM-3 -2.4H-0.4V-0.2H-3ZM1.6 -2.4H4.2V-0.2H1.6Z"/></g>`,
} as const;
