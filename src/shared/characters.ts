export type CharId =
  | 'pip' | 'gomi' | 'rolo' | 'torti' | 'glub' | 'zum' | 'roco' | 'volt'
  | 'chomp' | 'tiko' | 'dino' | 'ulu' | 'zigzag' | 'cami' | 'luki' | 'nevado'
  | 'mecha' | 'palomo' | 'prisma' | 'toro' | 'tuerca'
  | 'zaz' | 'ardi' | 'lata' | 'bruma';

export interface CharDef {
  id: CharId;
  name: string;
  /** Qué es (texto corto para la tarjeta). */
  kind: string;
  ability: string;
  desc: string;
  cooldown: number; // segundos
  color: string;
}

export const CHARACTERS: CharDef[] = [
  { id: 'pip', name: 'Pip', kind: 'Rana saltarina', ability: 'Salto de rana', desc: 'Salta 2 casillas, por encima de lo que sea.', cooldown: 6, color: '#5fd35f' },
  { id: 'gomi', name: 'Gomi', kind: 'Blob de chicle', ability: 'Brazo chicle', desc: 'Estira el brazo y deja una bomba hasta 3 casillas adelante.', cooldown: 8, color: '#ff8fc8' },
  { id: 'rolo', name: 'Rolo', kind: 'Armadillo', ability: 'Bomba rodante', desc: 'Lanza una bomba que rueda hasta chocar.', cooldown: 8, color: '#c9a27a' },
  { id: 'torti', name: 'Torti', kind: 'Tortuga tímida', ability: 'Caparazón', desc: 'Se mete al caparazón: invulnerable 2.5 s.', cooldown: 12, color: '#3fbf8f' },
  { id: 'glub', name: 'Glub', kind: 'Pez astronauta', ability: 'Burbuja', desc: 'Escudo que aguanta una explosión (6 s).', cooldown: 16, color: '#ff9a3a' },
  { id: 'zum', name: 'Zum', kind: 'Abeja veloz', ability: 'Vuelo', desc: 'Vuela sobre bloques y bombas 2.5 s.', cooldown: 10, color: '#ffd23f' },
  { id: 'roco', name: 'Roco', kind: 'Gólem de piedra', ability: 'Puñetazo', desc: 'Rompe de un golpe hasta 2 bloques enfrente.', cooldown: 7, color: '#9aa0b0' },
  { id: 'volt', name: 'Volt', kind: 'Robotito', ability: 'Bomba rápida', desc: 'Pone una bomba que explota en menos de 1 s.', cooldown: 6, color: '#4ad0ff' },
  { id: 'chomp', name: 'Chomp', kind: 'Monstruo glotón', ability: '¡Ñam!', desc: 'Se come el power-up más cercano (hasta 4 casillas).', cooldown: 7, color: '#a35cff' },
  { id: 'tiko', name: 'Tiko', kind: 'Conejo nervioso', ability: '¡Pánico!', desc: 'Corre aterrado: mucho más rápido por 3 s.', cooldown: 10, color: '#f0f0f8' },
  { id: 'dino', name: 'Dino', kind: 'Dinosaurio bebé', ability: 'Berrinche', desc: 'Patea lejos todas las bombas que lo rodean.', cooldown: 6, color: '#ff8a3a' },
  { id: 'ulu', name: 'Ulu', kind: 'Búho hipnotista', ability: 'Mirada hipnótica', desc: 'Paraliza 1.5 s a quien esté a 3 casillas.', cooldown: 13, color: '#b07ad8' },
  { id: 'zigzag', name: 'Zigzag', kind: 'Mago aprendiz', ability: 'Portal', desc: 'Se teletransporta a un lugar seguro del mapa.', cooldown: 12, color: '#5a6aff' },
  { id: 'cami', name: 'Cami', kind: 'Camaleona', ability: 'Camuflaje', desc: 'Se vuelve casi invisible 4 s (los bots no la ven).', cooldown: 13, color: '#8fe04a' },
  { id: 'luki', name: 'Luki', kind: 'Mapache ladrón', ability: 'Botín', desc: 'Saca algo de su costal: gana un power-up al azar.', cooldown: 15, color: '#8a8a9a' },
  { id: 'nevado', name: 'Nevado', kind: 'Yeti', ability: 'Rugido', desc: 'Ruge tan fuerte que rompe todos los bloques a su alrededor.', cooldown: 12, color: '#bfe8ff' },
  { id: 'mecha', name: 'Mecha', kind: 'Petardo con patas', ability: 'Detonador', desc: 'Detona al instante todas sus bombas.', cooldown: 5, color: '#ff4a3a' },
  { id: 'palomo', name: 'Palomo', kind: 'Paloma piloto', ability: 'Bombardeo aéreo', desc: 'Suelta una bomba extra sobre el rival más cercano (5 casillas).', cooldown: 13, color: '#8aa0c8' },
  { id: 'prisma', name: 'Prisma', kind: 'Unicornio', ability: 'Rayo arcoíris', desc: 'Paraliza 2 s a los rivales en línea recta (4 casillas).', cooldown: 10, color: '#ffb8f0' },
  { id: 'toro', name: 'Toro', kind: 'Torito bravo', ability: 'Embestida', desc: 'Se lanza hasta 3 casillas hacia adelante.', cooldown: 6, color: '#c0503a' },
  { id: 'tuerca', name: 'Tuerca', kind: 'Castor ingeniero', ability: 'Desactivar', desc: 'Desarma las bombas enemigas a 2 casillas.', cooldown: 10, color: '#b87a3a' },
  { id: 'zaz', name: 'Zaz', kind: 'Zorro tramposo', ability: 'Cambiazo', desc: 'Intercambia lugar con el rival más cercano.', cooldown: 15, color: '#ff7a1f' },
  { id: 'ardi', name: 'Ardi', kind: 'Ardilla voladora', ability: 'Planeo', desc: 'Planea 3 casillas por encima de lo que sea.', cooldown: 7, color: '#c08a5a' },
  { id: 'lata', name: 'Sir Lata', kind: 'Caballero de hojalata', ability: 'Armadura', desc: 'Invulnerable 3.5 s.', cooldown: 16, color: '#d0d8e8' },
  { id: 'bruma', name: 'Bruma', kind: 'Espíritu de niebla', ability: 'Atravesar', desc: 'Atraviesa bloques y bombas 3 s.', cooldown: 11, color: '#9ae8e0' },
];

export const CHAR_IDS: CharId[] = CHARACTERS.map((c) => c.id);

export function isCharId(v: unknown): v is CharId {
  return typeof v === 'string' && (CHAR_IDS as string[]).includes(v);
}

export function getChar(id: CharId): CharDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}
