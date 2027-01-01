import type { Rng } from './util.ts';
/** Invented airline names, by region. A name is never reused, and never contains a real airline's word. */
const PARTS: Record<string, [string[], string[]]> = {
  IN: [['Vaya', 'Nila', 'Garu', 'Tara', 'Suva', 'Meghi', 'Panka', 'Chandri', 'Kira', 'Asma', 'Himva', 'Saga', 'Udaya', 'Pava', 'Rohi', 'Dhru', 'Aruna', 'Neela'], ['dhan', 'vati', 'mira', 'loka', 'veda', 'nath', 'jyot', 'rath', 'pura', 'dhar', 'vana', 'shil', 'mala', 'kesh']],
  SA: [['Shahi', 'Mehra', 'Bengu', 'Lanka', 'Hima', 'Zari', 'Kohi', 'Rupa', 'Noori', 'Dhale'], ['baz', 'veer', 'sari', 'mandi', 'para', 'zor', 'dweep', 'khet']],
  NA: [['Cedar', 'Harlo', 'Bright', 'Lake', 'Mesa', 'Prair', 'Win', 'Fal', 'Cres', 'Stone', 'Merri', 'North', 'Silver', 'Tide', 'Ridge', 'Copper', 'Maple', 'Granite', 'Willow', 'Falcon'], ['well', 'ton', 'ridge', 'field', 'crest', 'haven', 'march', 'ford', 'brook', 'gate', 'wick', 'ley', 'burn', 'more']],
  EU: [['Vela', 'Nord', 'Alba', 'Cour', 'Ros', 'Lind', 'Brev', 'Monta', 'Sel', 'Oster', 'Calla', 'Vern', 'Halde', 'Tern', 'Marin', 'Fjel', 'Soren', 'Lumi'], ['aire', 'holm', 'mark', 'elle', 'ora', 'wald', 'berg', 'ien', 'ossa', 'stad', 'vik', 'anne', 'ero', 'ista']],
  ME: [['Saha', 'Najma', 'Zahra', 'Rima', 'Falak', 'Qamar', 'Badr', 'Sidra', 'Wadi', 'Layl', 'Dhow'], ['ra', 'yan', 'een', 'iya', 'oun', 'ar', 'eem', 'an']],
  EA: [['Haru', 'Ming', 'Sora', 'Tian', 'Kaze', 'Yun', 'Hana', 'Long', 'Minato', 'Qing', 'Byeol', 'Aki', 'Shan', 'Nara'], ['ming', 'zora', 'hai', 'kaze', 'lin', 'nami', 'feng', 'bada', 'yun', 'mori', 'he', 'dori']],
  SE: [['Ratu', 'Bunga', 'Suri', 'Dala', 'Chao', 'Mera', 'Sampa', 'Langi', 'Kelan', 'Tala', 'Binta', 'Sen'], ['wan', 'tara', 'jaya', 'phan', 'mas', 'lang', 'puri', 'nusa', 'thai', 'long']],
  LA: [['Sol', 'Cora', 'Alma', 'Tuca', 'Ande', 'Brisa', 'Quetz', 'Mar', 'Luma', 'Pampa', 'Isla', 'Condo', 'Vera'], ['mar', 'zul', 'inho', 'vento', 'ria', 'dora', 'allo', 'cielo', 'ela', 'ario']],
  AF: [['Bao', 'Sava', 'Nia', 'Zuri', 'Kilim', 'Taji', 'Ubu', 'Simba', 'Oka', 'Mara', 'Dju', 'Asha'], ['bab', 'nna', 'wezi', 'jaro', 'mbo', 'ntu', 'lani', 'kora', 'zi', 'nda']],
  OC: [['Coral', 'Tasma', 'Koru', 'Reef', 'Banks', 'Wara', 'Moana', 'South', 'Kea', 'Opal'], ['lea', 'nui', 'wing', 'tah', 'rua', 'bay', 'moor', 'ora']],
};
const TAIL = ['Air', 'Airways', 'Airlines', 'Air Lines', 'Aviation', 'Wings', 'Skyways', 'Air Services'];
export function makeName(rng: Rng, region: string, used: Set<string>, real: Set<string>): string {
  const [a, b] = PARTS[region] ?? PARTS.EU;
  for (let n = 0; ; n++) {
    let core = rng.pick(a) + rng.pick(b);
    // After thousands of airlines the plain pairs run out, so longer names appear.
    if (n > 25) core += rng.pick(b); if (n > 80) core += rng.pick(b);
    if (used.has(core) || real.has(core.toLowerCase())) continue;
    used.add(core);
    return core + ' ' + rng.pick(TAIL);
  }
}
