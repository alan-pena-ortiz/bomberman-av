export interface PixelArt {
  rows: string[];
  pal: Record<string, string>;
}

const K = '#14101c';

export const PU_ART: Record<number, PixelArt> = {
  1: {
    pal: { k: K, y: '#ffd23f', w: '#9aa0b8' },
    rows: ['.....y..', '....k...', '..kkkk..', '.kkwkkk.', '.kwkkkk.', '.kkkkkk.', '.kkkkkk.', '..kkkk..'],
  },
  2: {
    pal: { r: '#ff4b1f', y: '#ffd23f', w: '#fff6c8' },
    rows: ['...r....', '..rr..r.', '..ryr.r.', '.ryyrrr.', '.ryyyyr.', 'ryywwyyr', 'ryywwyyr', '.ryyyyr.'],
  },
  3: {
    pal: { y: '#ffe14d', k: '#b37400' },
    rows: ['....yyk.', '...yyk..', '..yyk...', '.yyyyyk.', '...yyk..', '..yyk...', '.yyk....', '.yk.....'],
  },
  4: {
    pal: { k: K, b: '#e0402e' },
    rows: ['..kkk...', '..kbk...', '..kbk...', '..kbk...', '..kbbkk.', '.kbbbbbk', '.kbbbbbk', '..kkkkk.'],
  },
};
