export type CharId = 'finn' | 'jake' | 'gumball' | 'ben' | 'steven' | 'blossom' | 'dexter' | 'chowder';

export interface CharDef {
  id: CharId;
  name: string;
  show: string;
  ability: string;
  desc: string;
  cooldown: number; // ticks
  color: string;
}

export const CHARACTERS: CharDef[] = [
  { id: 'finn', name: 'Finn', show: 'Hora de Aventura', ability: 'Salto heroico', desc: 'Salta 2 casillas, por encima de lo que sea.', cooldown: 120, color: '#4aa8ff' },
  { id: 'jake', name: 'Jake', show: 'Hora de Aventura', ability: 'Brazo elástico', desc: 'Estira el brazo y deja una bomba hasta 3 casillas adelante.', cooldown: 160, color: '#f6b52f' },
  { id: 'gumball', name: 'Gumball', show: 'El increíble mundo de Gumball', ability: 'Bomba rodante', desc: 'Lanza una bomba que rueda hasta chocar.', cooldown: 160, color: '#3fa6e8' },
  { id: 'ben', name: 'Ben', show: 'Ben 10', ability: 'Omnitrix', desc: 'Se transforma: invulnerable 2.5 s.', cooldown: 240, color: '#39ff14' },
  { id: 'steven', name: 'Steven', show: 'Steven Universe', ability: 'Burbuja', desc: 'Escudo que aguanta una explosión (6 s).', cooldown: 320, color: '#ff7aa8' },
  { id: 'blossom', name: 'Bombón', show: 'Las Chicas Superpoderosas', ability: 'Vuelo', desc: 'Vuela sobre bloques y bombas 2.5 s.', cooldown: 200, color: '#f78fb3' },
  { id: 'dexter', name: 'Dexter', show: 'El laboratorio de Dexter', ability: 'Bomba rápida', desc: 'Pone una bomba que explota en menos de 1 s.', cooldown: 120, color: '#9b59ff' },
  { id: 'chowder', name: 'Chowder', show: 'Chowder', ability: '¡Ñam!', desc: 'Se come el power-up más cercano (hasta 4 casillas).', cooldown: 140, color: '#c9a6e8' },
];

export const CHAR_IDS: CharId[] = CHARACTERS.map((c) => c.id);

export function isCharId(v: unknown): v is CharId {
  return typeof v === 'string' && (CHAR_IDS as string[]).includes(v);
}

export function getChar(id: CharId): CharDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}
