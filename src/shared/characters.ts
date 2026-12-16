export type CharId =
  | 'finn' | 'jake' | 'gumball' | 'ben' | 'steven' | 'blossom' | 'dexter' | 'chowder'
  | 'courage' | 'blue' | 'mandy' | 'buttercup' | 'grim' | 'jerry' | 'scooby' | 'shaggy'
  | 'knd1' | 'knd2' | 'knd3' | 'knd4' | 'knd5'
  | 'rigby' | 'mordecai' | 'skips' | 'hfghost';

export interface CharDef {
  id: CharId;
  name: string;
  show: string;
  ability: string;
  desc: string;
  cooldown: number; // ticks (20 por segundo)
  color: string;
}

const AT = 'Hora de Aventura';
const PPG = 'Las Chicas Superpoderosas';
const BM = 'Las sombrías aventuras de Billy y Mandy';
const KND = 'KND: Los chicos del barrio';
const RS = 'Un show más';

export const CHARACTERS: CharDef[] = [
  { id: 'finn', name: 'Finn', show: AT, ability: 'Salto heroico', desc: 'Salta 2 casillas, por encima de lo que sea.', cooldown: 120, color: '#4aa8ff' },
  { id: 'jake', name: 'Jake', show: AT, ability: 'Brazo elástico', desc: 'Estira el brazo y deja una bomba hasta 3 casillas adelante.', cooldown: 160, color: '#f6b52f' },
  { id: 'gumball', name: 'Gumball', show: 'El increíble mundo de Gumball', ability: 'Bomba rodante', desc: 'Lanza una bomba que rueda hasta chocar.', cooldown: 160, color: '#3fa6e8' },
  { id: 'ben', name: 'Ben', show: 'Ben 10', ability: 'Omnitrix', desc: 'Se transforma: invulnerable 2.5 s.', cooldown: 240, color: '#39ff14' },
  { id: 'steven', name: 'Steven', show: 'Steven Universe', ability: 'Burbuja', desc: 'Escudo que aguanta una explosión (6 s).', cooldown: 320, color: '#ff7aa8' },
  { id: 'blossom', name: 'Bombón', show: PPG, ability: 'Vuelo', desc: 'Vuela sobre bloques y bombas 2.5 s.', cooldown: 200, color: '#f78fb3' },
  { id: 'buttercup', name: 'Bellota', show: PPG, ability: 'Puño rudo', desc: 'Rompe de un golpe hasta 2 bloques enfrente.', cooldown: 140, color: '#53d46b' },
  { id: 'dexter', name: 'Dexter', show: 'El laboratorio de Dexter', ability: 'Bomba rápida', desc: 'Pone una bomba que explota en menos de 1 s.', cooldown: 120, color: '#9b59ff' },
  { id: 'chowder', name: 'Chowder', show: 'Chowder', ability: '¡Ñam!', desc: 'Se come el power-up más cercano (hasta 4 casillas).', cooldown: 140, color: '#c9a6e8' },
  { id: 'courage', name: 'Coraje', show: 'Coraje, el perro cobarde', ability: '¡Pánico!', desc: 'Corre aterrado: mucho más rápido por 3 s.', cooldown: 200, color: '#f29ac2' },
  { id: 'blue', name: 'Blue', show: 'La mansión Foster', ability: 'Berrinche', desc: 'Patea lejos todas las bombas que lo rodean.', cooldown: 120, color: '#3d8fe0' },
  { id: 'mandy', name: 'Mandy', show: BM, ability: 'Mirada fulminante', desc: 'Paraliza 1.5 s a quien esté a 3 casillas.', cooldown: 260, color: '#ffe066' },
  { id: 'grim', name: 'Puro Hueso', show: BM, ability: 'Portal', desc: 'Se teletransporta a un lugar seguro del mapa.', cooldown: 240, color: '#8a8aa8' },
  { id: 'jerry', name: 'Jerry', show: 'Tom y Jerry', ability: 'Escondite', desc: 'Se vuelve casi invisible 4 s (los bots no lo ven).', cooldown: 260, color: '#c07a3a' },
  { id: 'scooby', name: 'Scooby-Doo', show: 'Scooby-Doo', ability: 'Scooby galleta', desc: 'Se come una galleta: gana un power-up al azar.', cooldown: 300, color: '#b5762e' },
  { id: 'shaggy', name: 'Shaggy', show: 'Scooby-Doo', ability: 'Poder oculto', desc: 'Usa el 1% de su poder: rompe todos los bloques a su alrededor.', cooldown: 240, color: '#7cbf3c' },
  { id: 'knd1', name: 'Número 1', show: KND, ability: 'Orden de ataque', desc: 'Detona al instante todas sus bombas.', cooldown: 100, color: '#d63a3a' },
  { id: 'knd2', name: 'Número 2', show: KND, ability: 'Bombardeo aéreo', desc: 'Suelta una bomba extra sobre el rival más cercano (5 casillas).', cooldown: 260, color: '#8a5a2a' },
  { id: 'knd3', name: 'Número 3', show: KND, ability: 'Rayo arcoíris', desc: 'Paraliza 2 s a los rivales en línea recta (4 casillas).', cooldown: 200, color: '#5fd35f' },
  { id: 'knd4', name: 'Número 4', show: KND, ability: 'Embestida', desc: 'Se lanza hasta 3 casillas hacia adelante.', cooldown: 120, color: '#ff8a1f' },
  { id: 'knd5', name: 'Número 5', show: KND, ability: 'Desactivar', desc: 'Desarma las bombas enemigas a 2 casillas.', cooldown: 200, color: '#3a6fd8' },
  { id: 'rigby', name: 'Rigby', show: RS, ability: 'Cambiazo', desc: 'Intercambia lugar con el rival más cercano.', cooldown: 300, color: '#8a6a4a' },
  { id: 'mordecai', name: 'Mordecai', show: RS, ability: 'Planeo', desc: 'Planea 3 casillas por encima de lo que sea.', cooldown: 140, color: '#4a8fe8' },
  { id: 'skips', name: 'Skips', show: RS, ability: 'Inmortal', desc: 'Invulnerable 3.5 s.', cooldown: 320, color: '#e0e0ec' },
  { id: 'hfghost', name: 'Fantasmín', show: RS, ability: 'Fantasma', desc: 'Atraviesa bloques y bombas 3 s.', cooldown: 220, color: '#d8d8ee' },
];

export const CHAR_IDS: CharId[] = CHARACTERS.map((c) => c.id);

export function isCharId(v: unknown): v is CharId {
  return typeof v === 'string' && (CHAR_IDS as string[]).includes(v);
}

export function getChar(id: CharId): CharDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}
