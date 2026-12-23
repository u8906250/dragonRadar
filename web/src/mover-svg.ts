/**
 * 播放行程時在雷達上走的（plan-play.ts）：小車、走路的小人、飛機、船。中心在 0,0，螢幕像素，車大約 34 px 寬、人大約 40 px 高，
 * 車、人、船往右看（往左走時整個翻過來），飛機頭朝上（照方向轉）
 */
/** 走路的腳、手：大腿和小腿、上臂和前臂分開動（styles.css 的 mv-thigh、mv-shin、mv-upper）；外面一圈白邊，路線上才看得清楚。near 是靠近我們的那一邊 */
const LEG = (side: 'near' | 'far'): string =>
  `<g class="mv-thigh ${side}"><path class="mv-edge" d="M0 4V11"/><g class="mv-shin"><path class="mv-edge" d="M0 11V17.4H3"/><path class="mv-limb" d="M0 11V17"/><path class="mv-shoe" d="M0 17.4H3"/></g><path class="mv-limb" d="M0 4V11"/></g>`;
const ARM = (side: 'near' | 'far'): string => `<g class="mv-upper ${side}"><path class="mv-edge" d="M0.4 -5.6L0 0L3.6 3"/><path class="mv-limb arm" d="M0.4 -5.6L0 0L3.6 3"/></g>`;
export const MOVER_SVG = {
  car: `<ellipse class="mv-shadow" cx="0" cy="9.5" rx="15" ry="2.4"/><g class="mv-bob"><path class="mv-body" d="M-16 6.5V0.5C-16 -1.6 -14.6 -2.6 -12.6 -2.9L-8.4 -8.6C-7.6 -9.6 -6.6 -10 -5.4 -10H2.6C3.8 -10 4.8 -9.5 5.6 -8.6L10 -3.2L13.6 -2.3C15.3 -1.8 16 -0.8 16 0.8V6.5Z"/><path class="mv-glass" d="M-9.4 -3.2L-6 -7.8H-2V-3.2ZM0 -3.2V-7.8H2.8L6.8 -3.2Z"/><circle class="mv-lamp" cx="14" cy="1" r="1.5"/></g><circle class="mv-tyre" cx="-8.8" cy="6.6" r="3.6"/><circle class="mv-tyre" cx="8.8" cy="6.6" r="3.6"/><circle class="mv-hub" cx="-8.8" cy="6.6" r="1.4"/><circle class="mv-hub" cx="8.8" cy="6.6" r="1.4"/>`,
  walk: `<ellipse class="mv-shadow" cx="0" cy="18.6" rx="10" ry="2.4"/><g class="mv-bob">${ARM('far')}${LEG('far')}${LEG('near')}<rect class="mv-pack" x="-9" y="-7.4" width="6.6" height="10" rx="2.8"/><path class="mv-shirt" d="M-4.6 4.6L-4.2 -5.4C-4 -7.6 -2.4 -8.8 0 -8.8S4 -7.6 4.2 -5.4L4.6 4.6Z"/>${ARM('near')}<circle class="mv-face" cx="1" cy="-14" r="5.6"/><path class="mv-cap" d="M-4.8 -14.4C-4.8 -18.2 -2.2 -20.4 0.8 -20.4S6.4 -18.2 6.6 -15.6H10.6C11.2 -14.4 10.4 -13.8 9.4 -13.8Z"/></g>`,
  plane: `<path class="mv-body" d="M0 -16C2 -16 2.8 -13 2.8 -10.4V-4.4L15 3.6V7.4L2.8 3.8V10L6.6 13V15.6L0 13.8L-6.6 15.6V13L-2.8 10V3.8L-15 7.4V3.6L-2.8 -4.4V-10.4C-2.8 -13 -2 -16 0 -16Z"/><path class="mv-glass" d="M-1.5 -12.2C-1 -13.8 1 -13.8 1.5 -12.2V-10.6H-1.5Z"/>`,
  ship: `<g class="mv-bob"><path class="mv-body" d="M-16 2H16L12 9.5C11.6 10.2 11 10.5 10.2 10.5H-10.6C-11.4 10.5 -12 10.2 -12.4 9.5Z"/><path class="mv-deck" d="M-10 2V-4H8L10 2ZM-6 -4V-9H2V-4Z"/><path class="mv-glass" d="M-7.6 -2.4H-5V-0.2H-7.6ZM-3 -2.4H-0.4V-0.2H-3ZM1.6 -2.4H4.2V-0.2H1.6Z"/></g>`,
} as const;
