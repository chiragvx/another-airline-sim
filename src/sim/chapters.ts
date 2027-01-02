/** The chapters of a game and their lasting rewards, as plain text for the simulation and the screen. What a reward does is in story.ts. */
import type { StyleId } from './config.ts';

export const CHAPTERS: { name: string; goals: string[] }[] = [
  { name: 'Take off', goals: ['plane', 'route', 'month'] }, { name: 'A name at home', goals: ['five', 'profit', 'known'] }, { name: 'Over the border', goals: ['abroad', 'ten', 'duel'] }, { name: 'The national airline', goals: ['million', 'home', 'loved'] },
  { name: 'The big league', goals: ['fifty', 'top20', 'buy'] }, { name: 'Around the world', goals: ['hundred', 'regions', 'us'] }, { name: 'Legend', goals: ['tenmillion', 'reign', 'first'] },
];
export const PERKS: Record<string, { name: string; note: string }> = {
  fuel: { name: 'A fuel desk', note: 'You get 4% of your fuel bill back every month.' },
  hangar: { name: 'Your own hangar', note: 'You get 12% of your maintenance bill back every month.' },
  friends: { name: 'Friends at the airports', note: 'You get 7% of your airport fees back every month.' },
  academy: { name: 'A crew academy', note: 'More flights leave on time, and you get 4% of crew wages back.' },
  tenant: { name: 'A trusted tenant', note: 'You get 6% of aircraft rent back every month.' },
  fame: { name: 'A household name', note: 'A quarter more people at home know you now, and they keep hearing about you.' },
  charm: { name: 'Famous hospitality', note: 'People think better of you today, and a little better every month.' },
  backers: { name: 'Generous backers', note: 'Every prize you win from now on is half as big again.' },
  deals: { name: 'A hard bargainer', note: 'Other airlines cost you 15% less to buy, and a rival always accepts a truce.' },
};
/** The reward of a chapter. Cargo airlines get something they can use. */
export const perkOf = (style: StyleId, n: number) => (style === 'cargo' ? ['tenant', 'hangar', 'friends', 'academy', 'deals', 'fuel', 'backers'] : ['charm', 'fame', 'friends', 'academy', 'deals', 'fuel', 'backers'])[n];
