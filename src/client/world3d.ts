// Modo 3D: dibuja el mismo estado del juego con Three.js. La lógica, el online y los controles no cambian;
// los textos, partículas y el HUD los sigue dibujando la capa 2D encima (proyectando a la pantalla).
import {
  WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, PointLight, SpotLight, Object3D,
  Mesh, InstancedMesh, BoxGeometry, PlaneGeometry, SphereGeometry, CylinderGeometry, TorusGeometry,
  DodecahedronGeometry, RingGeometry, CircleGeometry, MeshLambertMaterial, MeshBasicMaterial, SpriteMaterial, Sprite,
  CanvasTexture, NearestFilter, LinearFilter, NearestMipmapLinearFilter, SRGBColorSpace, Color, Vector3, Vector2, AdditiveBlending, Group, PCFShadowMap,
  HalfFloatType, Points, PointsMaterial, BufferGeometry, BufferAttribute,
} from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, VignetteEffect, ChromaticAberrationEffect } from 'postprocessing';
import { W, H, SLOT_COLORS, T_WALL, T_BLOCK, F_ICE, F_MUD, F_BUSH, F_VOID, DX, DY, sec, TICK_RATE } from '../shared/constants.ts';
import { evOn } from '../shared/events.ts';
import type { GameState, Player } from '../shared/types.ts';
import type { View, Layout } from './render.ts';
import { charSprite, puSprite, themeTiles, THEME_INFO, type Particle } from './sprites.ts';

export interface Proj { x: number; y: number; s: number }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const WALL_H = 0.95;
const BLOCK_H = 0.8;

const texCache = new WeakMap<HTMLCanvasElement, CanvasTexture>();
function tex(c: HTMLCanvasElement, smooth = false): CanvasTexture {
  let t = texCache.get(c);
  if (!t) {
    t = new CanvasTexture(c);
    t.magFilter = smooth ? LinearFilter : NearestFilter;
    t.minFilter = smooth ? LinearFilter : NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = SRGBColorSpace;
    texCache.set(c, t);
  }
  return t;
}

function radial(inner: string, outer: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** Caja del power-up: fondo, borde y el icono pixelado. */
function puFace(kind: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 20;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  const rare = kind >= 6;
  g.fillStyle = rare ? '#ffffff' : '#ffd23f';
  g.fillRect(0, 0, 20, 20);
  g.fillStyle = rare ? '#3a1a5a' : '#1e2a5a';
  g.fillRect(1, 1, 18, 18);
  g.drawImage(puSprite(kind), 2, 2, 16, 16);
  return c;
}

/** Bloque de colores para la piñata. */
function pinataFace(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d')!;
  const cols = ['#ff5aa8', '#ffe14d', '#40c4ff', '#69f0ae', '#ff8a3a'];
  for (let i = 0; i < 16; i++) {
    g.fillStyle = cols[Math.floor(i / 3.2) % cols.length];
    g.fillRect(0, i, 16, 1);
  }
  g.fillStyle = '#14101c';
  g.fillRect(4, 4, 2, 2);
  g.fillRect(10, 4, 2, 2);
  return c;
}

interface BombParts { g: Group; body: Mesh; spark: Mesh; mat: MeshLambertMaterial }
interface PlayerParts { g: Group; spr: Sprite; trail: Sprite[]; blob: Mesh; ring: Mesh; shield: Mesh; aura: Mesh }

export class World3D {
  canvas: HTMLCanvasElement;
  private gl: WebGLRenderer;
  private scene = new Scene();
  private cam = new PerspectiveCamera(30, 1, 0.5, 200);
  private hemi = new HemisphereLight(0xffffff, 0x404060, 1.6);
  private sun = new DirectionalLight(0xffffff, 2.4);
  private fireLight = new PointLight(0xff8a30, 0, 7, 1.4);
  private meLight = new PointLight(0xfff0c0, 0, 4.5, 1.2);
  private spot = new SpotLight(0xfff6c0, 0, 30, 0.22, 0.5, 0.8);
  private dummy = new Object3D();
  private v3 = new Vector3();
  private col = new Color();
  private w = 1;
  private h = 1;
  private dpr = 1;
  private fitKey = '';
  private offX = 0;
  private offY = 0;
  private quality = 2; // 2 = sombras y resolución alta, 1 = media, 0 = baja
  private slowFrames = 0;
  private lastNow = 0;

  // tablero
  private floorCanvas = document.createElement('canvas');
  private floorTex: CanvasTexture;
  private floorMesh: Mesh;
  private base: InstancedMesh;
  private walls: InstancedMesh;
  private blocks: InstancedMesh;
  private wallMat = new MeshLambertMaterial();
  private blockMat = new MeshLambertMaterial();
  private bushes: InstancedMesh;
  private bushesMine: InstancedMesh;
  private flamesOut: InstancedMesh;
  private flamesIn: InstancedMesh;
  private tints: InstancedMesh;
  private pinata: Mesh;
  private floorKey = '';
  private themeKey = -1;
  private prevGrid: number[] | null = null;
  private born = new Map<number, number>(); // casilla -> ms en que apareció un muro/bloque
  private dying: { i: number; at: number }[] = [];
  private zoom = { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };

  // objetos que se reciclan
  private bombs: BombParts[] = [];
  private pus: { m: Mesh; glow: Sprite }[] = [];
  private puMats = new Map<number, MeshLambertMaterial>();
  private players = new Map<number, PlayerParts>();
  private portals: Mesh[] = [];
  private rocks: Mesh[] = [];
  private tornado: Group;
  private glowTex: CanvasTexture;
  private blobTex: CanvasTexture;
  // efectos (postprocesado y "jugo")
  private composer: EffectComposer;
  private bloom: BloomEffect;
  private chroma: ChromaticAberrationEffect;
  private chromaPass: EffectPass;
  private fxPass: EffectPass;
  private chromaAmt = 0;
  private kick = 0; // zoom de impacto
  /** Vista en primera persona (se activa desde fuera). */
  fp = false;
  /** Ángulo al que mira la cámara en primera persona (radianes, acumulado: no se envuelve). */
  fpYaw = 0;
  private yaw = 0;
  private fpLive = false; // primera persona activa este cuadro (estoy vivo)
  private fpPos = { x: 0, y: 0 };
  private boomLight = new PointLight(0xffb060, 0, 6, 1.3);
  private boomLightT = 0;
  private waves: { m: Mesh; at: number; big: boolean }[] = [];
  private lastTick = -1;
  private juice = new Map<number, { born: number; hop: number; alive: boolean }>();
  private amb: Points;
  private ambPos: Float32Array;
  private ambVel: Float32Array;
  private ambKind: Particle | '' = '';
  private bgKey = -1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = new WebGLRenderer({ canvas, antialias: false, stencil: false, powerPreference: 'high-performance' });
    this.gl.setClearColor(0x1b1530, 1);
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = PCFShadowMap;

    const sc = this.scene;
    this.hemi.position.set(0, 20, 0);
    sc.add(this.hemi);
    this.sun.position.set(W / 2 - 6, 14, H / 2 + 7);
    this.sun.target.position.set(W / 2, 0, H / 2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sh = this.sun.shadow.camera;
    sh.left = -11; sh.right = 11; sh.top = 11; sh.bottom = -11; sh.near = 1; sh.far = 40;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    sc.add(this.sun, this.sun.target, this.fireLight, this.meLight, this.spot, this.spot.target, this.boomLight);

    // postprocesado: brillo (bloom) en fuego/chispas/portales, aberración cromática en los golpes y viñeta
    this.composer = new EffectComposer(this.gl, { frameBufferType: HalfFloatType });
    this.composer.addPass(new RenderPass(sc, this.cam));
    this.bloom = new BloomEffect({ luminanceThreshold: 1.25, luminanceSmoothing: 0.2, intensity: 1.35, mipmapBlur: true, radius: 0.72 });
    this.fxPass = new EffectPass(this.cam, this.bloom, new VignetteEffect({ offset: 0.32, darkness: 0.55 }));
    this.composer.addPass(this.fxPass);
    this.chroma = new ChromaticAberrationEffect({ offset: new Vector2(0, 0), radialModulation: true, modulationOffset: 0.15 });
    this.chromaPass = new EffectPass(this.cam, this.chroma);
    this.composer.addPass(this.chromaPass);

    // partículas del escenario (nieve, brasas, hojas…) flotando en 3D
    const N = 170;
    this.ambPos = new Float32Array(N * 3);
    this.ambVel = new Float32Array(N * 3);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.ambPos, 3));
    this.amb = new Points(geo, new PointsMaterial({ size: 0.12, map: tex(radial('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), true), transparent: true, depthWrite: false }));
    this.amb.frustumCulled = false;
    sc.add(this.amb);

    this.glowTex = tex(radial('rgba(255,230,140,0.9)', 'rgba(255,230,140,0)'), true);
    this.blobTex = tex(radial('rgba(0,0,0,0.55)', 'rgba(0,0,0,0)'), true);

    // piso: un solo plano con todas las casillas pintadas
    this.floorCanvas.width = W * 16;
    this.floorCanvas.height = H * 16;
    this.floorTex = new CanvasTexture(this.floorCanvas);
    this.floorTex.magFilter = this.floorTex.minFilter = NearestFilter;
    this.floorTex.generateMipmaps = false;
    this.floorTex.colorSpace = SRGBColorSpace;
    this.floorMesh = new Mesh(new PlaneGeometry(W, H), new MeshLambertMaterial({ map: this.floorTex, alphaTest: 0.5 }));
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.position.set(W / 2, 0, H / 2);
    this.floorMesh.receiveShadow = true;
    sc.add(this.floorMesh);

    // base de la "isla" (da grosor al mapa)
    this.base = new InstancedMesh(new BoxGeometry(1, 0.6, 1), new MeshLambertMaterial({ color: 0x3a3048 }), W * H);
    sc.add(this.base);

    this.walls = new InstancedMesh(new BoxGeometry(1, WALL_H, 1), this.wallMat, W * H);
    this.walls.castShadow = this.walls.receiveShadow = true;
    this.blocks = new InstancedMesh(new BoxGeometry(0.9, BLOCK_H, 0.9), this.blockMat, W * H);
    this.blocks.castShadow = this.blocks.receiveShadow = true;
    sc.add(this.walls, this.blocks);

    const bushGeo = new DodecahedronGeometry(0.46, 0);
    this.bushes = new InstancedMesh(bushGeo, new MeshLambertMaterial({ color: 0x2f8a3a, flatShading: true }), W * H);
    this.bushes.castShadow = true;
    this.bushesMine = new InstancedMesh(bushGeo, new MeshLambertMaterial({ color: 0x3aa848, flatShading: true, transparent: true, opacity: 0.4, depthWrite: false }), W * H);
    sc.add(this.bushes, this.bushesMine);

    const fireOut = new MeshBasicMaterial({ transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
    fireOut.color.setRGB(3.2, 0.9, 0.18);
    const fireIn = new MeshBasicMaterial({ transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
    fireIn.color.setRGB(3.4, 2.8, 1.5);
    this.flamesOut = new InstancedMesh(new BoxGeometry(1, 1, 1), fireOut, W * H);
    this.flamesIn = new InstancedMesh(new BoxGeometry(1, 1, 1), fireIn, W * H);
    this.flamesOut.renderOrder = 2;
    sc.add(this.flamesIn, this.flamesOut);

    const tintGeo = new PlaneGeometry(0.96, 0.96);
    tintGeo.rotateX(-Math.PI / 2);
    this.tints = new InstancedMesh(tintGeo, new MeshBasicMaterial({ transparent: true, opacity: 1, blending: AdditiveBlending, depthWrite: false }), W * H * 2);
    this.tints.renderOrder = 1;
    this.tints.setColorAt(0, this.col.set(0));
    sc.add(this.tints);

    this.pinata = new Mesh(new BoxGeometry(0.92, 0.85, 0.92), new MeshLambertMaterial({ map: tex(pinataFace()) }));
    this.pinata.castShadow = true;
    sc.add(this.pinata);

    this.tornado = new Group();
    for (let k = 0; k < 6; k++) {
      const ring = new Mesh(new TorusGeometry(0.14 + k * 0.08, 0.035, 6, 20), new MeshBasicMaterial({ color: 0xd8e8f0, transparent: true, opacity: 0.8 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.1 + k * 0.22;
      this.tornado.add(ring);
    }
    sc.add(this.tornado);
    // las mallas instanciadas cambian de tamaño cada cuadro: que Three no las descarte por su caja inicial
    for (const m of [this.base, this.walls, this.blocks, this.bushes, this.bushesMine, this.flamesOut, this.flamesIn, this.tints]) m.frustumCulled = false;
  }

  dispose(): void {
    this.gl.dispose();
  }

  resize(w: number, h: number, dpr: number): void {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.applyQuality();
    this.fitKey = '';
  }

  /** Fondo con el degradado del escenario. */
  private background(theme: number): void {
    if (theme === this.bgKey) return;
    this.bgKey = theme;
    const info = THEME_INFO[theme] ?? THEME_INFO[0];
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 256;
    const g = c.getContext('2d')!;
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, info.bg);
    gr.addColorStop(1, info.bg2);
    g.fillStyle = gr;
    g.fillRect(0, 0, 4, 256);
    const t = tex(c, true);
    this.scene.background = t;
  }

  private applyQuality(): void {
    const pr = this.quality === 2 ? Math.min(2, this.dpr) : this.quality === 1 ? Math.min(1.5, this.dpr) : 1;
    this.gl.setPixelRatio(pr);
    this.gl.setSize(this.w, this.h, false);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    this.gl.shadowMap.enabled = this.quality > 0;
    this.sun.castShadow = this.quality > 0;
    if (this.composer) {
      this.composer.setSize(this.w, this.h, false);
      this.chromaPass.enabled = this.quality === 2;
    }
  }

  /** ¿Se está viendo en primera persona ahora mismo? */
  get fpOn(): boolean {
    return this.fpLive;
  }

  /** Ángulo actual (suavizado) de la cámara en primera persona. */
  get fpAngle(): number {
    return this.yaw;
  }

  /** Primera persona: cámara a la altura de los ojos de mi personaje, mirando a donde voy. */
  private fpCamera(v: View, me: Player, shake: { x: number; y: number }, dtMs: number): void {
    const pos = v.posOf?.(me) ?? me;
    const moved = Math.abs(pos.x - this.fpPos.x) + Math.abs(pos.y - this.fpPos.y);
    if (!this.fpLive || moved > 2) this.yaw = this.fpYaw; // recién activado o reaparecí: sin giro
    this.fpPos = { x: pos.x, y: pos.y };
    this.yaw += (this.fpYaw - this.yaw) * Math.min(1, (dtMs / 1000) * 14);
    const walking = me.moving && me.stun === 0;
    const bob = walking ? Math.sin(v.now / 105) * 0.028 : 0;
    const lift = me.fly > 0 ? 0.45 : 0;
    // un poco detrás del centro de la casilla para ver la bomba que acabo de poner a mis pies
    const back = 0.22;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    // campo de visión horizontal parecido en vertical y horizontal (sin ojo de pez)
    const aspect = this.w / Math.max(1, this.h);
    const vf = (2 * Math.atan(Math.tan((68 * Math.PI) / 360) / aspect) * 180) / Math.PI;
    if (aspect < 1) {
      // vertical: el horizonte un poco más arriba, para que los controles no tapen lo importante
      this.cam.aspect = this.w / (this.h * 1.16);
      this.cam.setViewOffset(this.w, this.h * 1.16, 0, this.h * 0.16, this.w, this.h);
    } else {
      this.cam.aspect = aspect;
      this.cam.clearViewOffset();
    }
    this.cam.position.set(pos.x + 0.5 - fx * back, 0.62 + bob + lift, pos.y + 0.5 - fz * back);
    const sway = me.stun > 0 ? Math.sin(v.now / 90) * 0.06 : 0;
    this.cam.rotation.set(-0.2 + shake.y * 0.004, this.yaw + shake.x * 0.004, sway, 'YXZ');
    this.cam.fov = Math.min(96, Math.max(58, vf)) - this.kick * 2.2;
    this.cam.near = 0.05;
    this.cam.far = 70;
    this.cam.updateProjectionMatrix();
  }

  /** Cambios del escenario al entrar/salir de primera persona (muros altos, piso con mipmaps). */
  private fpLook = false;
  private setFpLook(on: boolean): void {
    if (on === this.fpLook) return;
    this.fpLook = on;
    this.floorTex.minFilter = on ? NearestMipmapLinearFilter : NearestFilter;
    this.floorTex.generateMipmaps = on;
    this.floorTex.needsUpdate = true;
    this.fitKey = '';
  }

  /** Coordenadas del tablero (casillas; el centro de una es +0.5) a la pantalla. */
  project(x: number, z: number, h = 0): Proj {
    const p = this.v3.set(x, h, z).project(this.cam);
    if (p.z > 1) return { x: -1e4, y: -1e4, s: 0 }; // detrás de la cámara (primera persona)
    const sx = ((p.x + 1) / 2) * this.w;
    const sy = ((1 - p.y) / 2) * this.h;
    const q = this.v3.set(x + 0.5, h, z).project(this.cam);
    const s = Math.abs(((q.x + 1) / 2) * this.w - sx) * 2;
    return { x: sx, y: sy, s };
  }

  /** Cámara: encuadra la zona jugable dentro del rectángulo del tablero. */
  private fit(L: Layout): void {
    const z = this.zoom;
    const key = [this.w, this.h, L.bx, L.by, L.T, z.x0, z.y0, z.x1, z.y1].join(',');
    if (key === this.fitKey) return;
    this.fitKey = key;
    // vertical: más desde arriba (el tablero queda más alto); horizontal: más inclinada (más 3D)
    const TILT = ((L.landscape ? 50 : 62) * Math.PI) / 180;
    const cx = (z.x0 + z.x1 + 1) / 2;
    const cz = (z.y0 + z.y1 + 1) / 2;
    const rw = W * L.T;
    const rh = H * L.T;
    const tx = L.bx + rw / 2;
    const ty = L.by + rh / 2;
    this.cam.aspect = this.w / this.h;
    this.cam.clearViewOffset();
    let d = 22;
    const corners: [number, number, number][] = [];
    for (const x of [z.x0, z.x1 + 1]) for (const y of [z.y0, z.y1 + 1]) for (const hh of [0, WALL_H]) corners.push([x, y, hh]);
    let bb = { x0: 0, y0: 0, x1: 0, y1: 0 };
    for (let it = 0; it < 6; it++) {
      this.cam.position.set(cx, Math.sin(TILT) * d, cz + Math.cos(TILT) * d);
      this.cam.lookAt(cx, 0, cz);
      this.cam.updateProjectionMatrix();
      this.cam.updateMatrixWorld();
      bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const [x, y, hh] of corners) {
        const p = this.project(x, y, hh);
        bb.x0 = Math.min(bb.x0, p.x); bb.x1 = Math.max(bb.x1, p.x);
        bb.y0 = Math.min(bb.y0, p.y); bb.y1 = Math.max(bb.y1, p.y);
      }
      const k = Math.max((bb.x1 - bb.x0) / (rw * 0.98), (bb.y1 - bb.y0) / (rh * 0.98), 1 / 1.6);
      d *= k;
    }
    // planos de recorte ajustados a la distancia real: más precisión de profundidad (evita parpadeos en iPhone)
    this.cam.near = Math.max(1, d * 0.25);
    this.cam.far = d * 2.5 + 20;
    this.cam.updateProjectionMatrix();
    this.offX = (bb.x0 + bb.x1) / 2 - tx;
    this.offY = (bb.y0 + bb.y1) / 2 - ty;
  }

  /** Rectángulo de pantalla que ocupa el tablero (para destellos y bordes). */
  screenRect(): { x: number; y: number; w: number; h: number } {
    if (this.fpLive) return { x: 0, y: 0, w: this.w, h: this.h };
    const z = this.zoom;
    const a = this.project(z.x0, z.y0, 0);
    const b = this.project(z.x1 + 1, z.y1 + 1, 0);
    const c = this.project(z.x0, z.y1 + 1, 0);
    const x0 = Math.min(a.x, c.x);
    const x1 = Math.max(b.x, this.project(z.x1 + 1, z.y0, 0).x);
    return { x: x0, y: a.y - (WALL_H * a.s), w: x1 - x0, h: b.y - a.y + WALL_H * a.s };
  }

  private buildFloor(s: GameState): void {
    const theme = s.theme ?? 0;
    const floor = s.floor ?? [];
    const key = theme + '|' + floor.join('');
    if (key === this.floorKey) return;
    this.floorKey = key;
    const tiles = themeTiles(theme);
    const g = this.floorCanvas.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, W * 16, H * 16);
    const T = 16;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    let nb = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const fl = floor[y * W + x];
        if (fl === F_VOID) continue;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        const px = x * T;
        const py = y * T;
        g.drawImage((x + y) % 2 ? tiles.floorA : tiles.floorB, px, py, T, T);
        if (fl === F_ICE) {
          g.fillStyle = 'rgba(190,240,255,0.6)';
          g.fillRect(px, py, T, T);
          g.fillStyle = 'rgba(255,255,255,0.8)';
          g.fillRect(px + 2, py + 3, 6, 1);
          g.fillRect(px + 9, py + 10, 4, 1);
        } else if (fl === F_MUD) {
          g.fillStyle = 'rgba(90,55,25,0.8)';
          g.beginPath();
          g.ellipse(px + 8, py + 8, 8, 7, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = 'rgba(140,95,50,0.85)';
          g.fillRect(px + 4, py + 5, 2, 1);
          g.fillRect(px + 10, py + 9, 2, 1);
        } else if (fl === F_BUSH) {
          g.fillStyle = 'rgba(20,70,25,0.45)';
          g.fillRect(px, py, T, T);
        }
        this.dummy.position.set(x + 0.5, -0.33, y + 0.5); // tapa 3 cm bajo el piso: evita z-fighting en GPUs móviles
        this.dummy.scale.set(1, 1, 1);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.base.setMatrixAt(nb++, this.dummy.matrix);
      }
    }
    this.base.count = nb;
    this.base.instanceMatrix.needsUpdate = true;
    this.floorTex.needsUpdate = true;
    if (x1 < 0) { x0 = 0; y0 = 0; x1 = W - 1; y1 = H - 1; }
    this.zoom = { x0, y0, x1, y1 };
    if (theme !== this.themeKey) {
      this.themeKey = theme;
      this.wallMat.map = tex(tiles.wall);
      this.blockMat.map = tex(tiles.block);
      this.wallMat.needsUpdate = this.blockMat.needsUpdate = true;
      const info = THEME_INFO[theme] ?? THEME_INFO[0];
      (this.base.material as MeshLambertMaterial).color.set(info.bg2).lerp(this.col.set(0x5a4a6a), 0.35);
    }
  }

  render(v: View, L: Layout, shake: { x: number; y: number }): void {
    const s = v.s;
    const now = v.now;
    const dtMs = this.lastNow ? now - this.lastNow : 16;
    this.lastNow = now;
    this.adapt(dtMs);
    this.background(s.theme ?? 0);
    this.buildFloor(s);
    this.impacts(v, s, now);
    const me = this.fp ? s.players.find((p) => p.id === v.meId && p.alive) : undefined;
    const wasFp = this.fpLive;
    this.fpLive = !!me;
    if (me) this.fpCamera(v, me, shake, dtMs);
    else {
      if (wasFp) {
        // al morir (o salir de la primera persona) vuelve la vista de arriba
        this.fitKey = '';
        this.cam.rotation.set(0, 0, 0);
      }
      this.fit(L);
      this.cam.fov = 30 - this.kick;
      this.cam.setViewOffset(this.w, this.h, this.offX + shake.x, this.offY + shake.y, this.w, this.h);
      this.cam.updateProjectionMatrix();
    }
    this.setFpLook(this.fpLive);
    this.ambient(s, Math.min(0.05, dtMs / 1000), now);

    this.lights(v, s);
    this.drawGrid(v, s);
    this.drawBushes(v, s);
    this.drawPortals(v, s);
    this.drawPowerups(v, s);
    this.drawBombs(v, s);
    this.drawFlames(v, s);
    this.drawPlayers(v, s);
    this.drawEvent(v, s);
    this.drawWaves(now);
    if (this.quality > 0) {
      this.chroma.offset.set(this.chromaAmt, this.chromaAmt * 0.6);
      this.composer.render(dtMs / 1000);
    } else this.gl.render(this.scene, this.cam);
  }

  /** Explosiones: onda expansiva, destello de luz, aberración cromática y un zoom de golpe. */
  private impacts(v: View, s: GameState, now: number): void {
    const decay = 0.88;
    this.chromaAmt *= decay;
    this.kick *= 0.86;
    this.boomLightT *= 0.86;
    this.boomLight.intensity = this.boomLightT;
    if (s.tick === this.lastTick) return;
    if (s.tick < this.lastTick || this.lastTick < 0) {
      // ronda nueva: todos aparecen con un rebote
      this.juice.clear();
      for (const p of s.players) this.juice.set(p.id, { born: now, hop: 0, alive: true });
    }
    this.lastTick = s.tick;
    const booms = s.events.filter((e) => e.e === 'boom') as { x: number; y: number }[];
    const big = booms.length >= 3;
    for (const b of booms) this.wave(b.x + 0.5, b.y + 0.5, big, now);
    if (booms.length) {
      const b = booms[booms.length - 1];
      this.boomLight.position.set(b.x + 0.5, 1.2, b.y + 0.5);
      this.boomLightT = Math.min(40, 14 + booms.length * 5);
      this.chromaAmt = Math.max(this.chromaAmt, big ? 0.006 : 0.0025);
      this.kick = Math.max(this.kick, big ? 1.6 : 0.6);
    }
    for (const e of s.events) {
      if (e.e === 'evhit' && (e.kind === 'storm' || e.kind === 'meteor')) {
        this.chromaAmt = Math.max(this.chromaAmt, 0.009);
        this.kick = Math.max(this.kick, 1.8);
      }
      if (e.e === 'ability' || e.e === 'respawn') {
        const j = this.juice.get(e.id) ?? { born: 0, hop: 0, alive: true };
        if (e.e === 'ability') j.hop = now;
        else j.born = now;
        this.juice.set(e.id, j);
      }
      if (e.e === 'die') this.chromaAmt = Math.max(this.chromaAmt, 0.004);
    }
    void v;
  }

  private wave(x: number, z: number, big: boolean, now: number): void {
    let w = this.waves.find((o) => !o.m.visible);
    if (!w) {
      if (this.waves.length > 24) return;
      const g = new RingGeometry(0.82, 1, 40);
      g.rotateX(-Math.PI / 2);
      const mat = new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
      mat.color.setRGB(2.6, 1.4, 0.5);
      w = { m: new Mesh(g, mat), at: 0, big: false };
      this.scene.add(w.m);
      this.waves.push(w);
    }
    w.at = now;
    w.big = big;
    w.m.visible = true;
    w.m.position.set(x, 0.08, z);
  }

  private drawWaves(now: number): void {
    for (const w of this.waves) {
      if (!w.m.visible) continue;
      const k = (now - w.at) / (w.big ? 480 : 340);
      if (k >= 1) { w.m.visible = false; continue; }
      const r = 0.3 + (w.big ? 2.6 : 1.7) * (1 - (1 - k) * (1 - k));
      w.m.scale.set(r, 1, r);
      (w.m.material as MeshBasicMaterial).opacity = (1 - k) * 0.9;
    }
  }

  /** Partículas del escenario: cada tema se mueve distinto. */
  private ambient(s: GameState, dt: number, now: number): void {
    const info = THEME_INFO[s.theme ?? 0] ?? THEME_INFO[0];
    const n = this.ambPos.length / 3;
    const m = this.amb.material as PointsMaterial;
    const box = () => [-2 + Math.random() * (W + 4), Math.random() * 6, -2 + Math.random() * (H + 4)];
    const VEL: Record<Particle, [number, number, number]> = {
      leaf: [0.3, -0.5, 0.1], sand: [2.2, -0.1, 0.3], snow: [0.15, -0.7, 0.05], ember: [0.1, 0.9, 0], sprinkle: [0, -0.9, 0],
      star: [0, 0, 0], bubble: [0, 0.7, 0], warp: [0, 0, 4], firefly: [0, 0.05, 0], bat: [1.6, 0, 0.3],
    };
    if (info.particle !== this.ambKind) {
      this.ambKind = info.particle;
      const LOOK: Record<Particle, [number, number, number, number, boolean]> = {
        leaf: [0.5, 1.2, 0.5, 0.16, false], sand: [1.4, 1.1, 0.7, 0.06, false], snow: [1.3, 1.3, 1.4, 0.12, false],
        ember: [3.5, 1.2, 0.3, 0.1, true], sprinkle: [1.6, 0.7, 1.2, 0.09, false], star: [2, 2, 2.4, 0.07, true],
        bubble: [0.8, 1.6, 2, 0.12, true], warp: [2.6, 1.6, 0.8, 0.07, true], firefly: [1.8, 2.6, 0.6, 0.1, true], bat: [0.08, 0.04, 0.1, 0.26, false],
      };
      const [r, g, b, size, add] = LOOK[info.particle];
      m.color.setRGB(r, g, b);
      m.size = size;
      m.blending = add ? AdditiveBlending : 1;
      m.toneMapped = !add;
      m.needsUpdate = true;
      for (let i = 0; i < n; i++) {
        const [x, y, z] = box();
        this.ambPos.set([x, info.particle === 'star' ? 3 + y : y, z], i * 3);
        const v = VEL[info.particle];
        this.ambVel.set([v[0] * (0.6 + Math.random() * 0.8), v[1] * (0.6 + Math.random() * 0.8), v[2] * (0.6 + Math.random() * 0.8)], i * 3);
      }
    }
    const p = this.ambPos;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const wob = info.particle === 'leaf' || info.particle === 'firefly' || info.particle === 'bubble' ? Math.sin(now / 600 + i) * 0.4 : 0;
      p[k] += (this.ambVel[k] + wob) * dt;
      p[k + 1] += this.ambVel[k + 1] * dt;
      p[k + 2] += this.ambVel[k + 2] * dt + (info.particle === 'firefly' ? Math.cos(now / 700 + i) * 0.3 * dt : 0);
      if (p[k] > W + 2 || p[k + 1] < -0.2 || p[k + 1] > 6.5 || p[k + 2] > H + 3) {
        const [x, y, z] = box();
        p[k] = info.particle === 'sand' || info.particle === 'bat' ? -2 : x;
        p[k + 1] = this.ambVel[k + 1] < 0 ? 6 : this.ambVel[k + 1] > 0 ? 0 : y;
        p[k + 2] = info.particle === 'warp' ? -2 : z;
      }
    }
    (this.amb.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
    m.opacity = info.particle === 'star' ? 0.6 + 0.4 * Math.sin(now / 400) : 0.85;
  }

  /** Baja la calidad sola si el teléfono no da los cuadros por segundo. */
  private adapt(dtMs: number): void {
    if (dtMs > 26 && dtMs < 200) this.slowFrames++;
    else this.slowFrames = Math.max(0, this.slowFrames - 1);
    if (this.slowFrames > 90 && this.quality > 0) {
      this.quality--;
      this.slowFrames = 0;
      this.applyQuality();
    }
  }

  private lights(v: View, s: GameState): void {
    const ev = s.ev;
    let dim = 1;
    let meL = 0;
    let spotL = 0;
    if (ev && (evOn(s, 'fog') || evOn(s, 'blackout') || evOn(s, 'spotlight'))) {
      const start = ev.kind === 'spotlight' ? ev.boom : ev.at;
      const fade = Math.max(0, Math.min(1, (s.tick - start) / sec(0.8), (ev.until - s.tick) / sec(0.8)));
      const k = ev.kind === 'fog' ? 0.1 : ev.kind === 'blackout' ? 0.03 : 0.08;
      dim = lerp(1, k, fade);
      meL = ev.kind === 'spotlight' ? 0.35 * fade : (ev.kind === 'fog' ? 1.4 : 0.9) * fade;
      if (ev.kind === 'spotlight') {
        spotL = 60 * fade;
        const t = (s.tick - ev.boom) / TICK_RATE;
        const x = W / 2 + Math.sin(t * 0.9) * (W / 2 - 1.5);
        const z = H / 2 + Math.sin(t * 1.37 + 1) * (H / 2 - 1.5);
        this.spot.position.set(x, 12, z + 1);
        this.spot.target.position.set(x, 0, z);
      }
    }
    this.hemi.intensity = 1.6 * dim;
    this.sun.intensity = 2.4 * dim;
    this.spot.intensity = spotL;
    const me = s.players.find((p) => p.id === v.meId && p.alive);
    if (me && meL > 0) {
      const pos = v.posOf?.(me) ?? me;
      this.meLight.position.set(pos.x + 0.5, 1.4, pos.y + 0.5);
      this.meLight.intensity = meL * 6;
    } else this.meLight.intensity = 0;
  }

  private place(m: InstancedMesh, i: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0): void {
    this.dummy.position.set(x, y, z);
    this.dummy.scale.set(sx, sy, sz);
    this.dummy.rotation.set(0, ry, 0);
    this.dummy.updateMatrix();
    m.setMatrixAt(i, this.dummy.matrix);
  }

  private drawGrid(v: View, s: GameState): void {
    const g = s.grid;
    const now = v.now;
    // apariciones (muerte súbita, muros temporales) y bloques que se rompen
    if (this.prevGrid && this.prevGrid.length === g.length && s.tick > 2) {
      for (let i = 0; i < g.length; i++) {
        const was = this.prevGrid[i];
        if (g[i] !== was && (g[i] === T_WALL || g[i] === T_BLOCK)) this.born.set(i, now);
        if (was === T_BLOCK && g[i] !== T_BLOCK && g[i] !== T_WALL) this.dying.push({ i, at: now });
      }
    } else {
      this.born.clear();
      this.dying = [];
    }
    this.prevGrid = g.slice();
    const floor = s.floor ?? [];
    const pin = s.ev?.kind === 'pinata' && s.ev.tiles.length && g[s.ev.tiles[0]] === T_BLOCK ? s.ev.tiles[0] : -1;
    let nw = 0;
    let nb = 0;
    // en primera persona los muros son más altos que los ojos: no se ve por encima (como un laberinto)
    const wk = this.fpLive ? 1.75 : 1;
    const bk = this.fpLive ? 1.3 : 1;
    for (let i = 0; i < g.length; i++) {
      const t = g[i];
      if (t !== T_WALL && t !== T_BLOCK) continue;
      if (floor[i] === F_VOID) continue;
      const x = (i % W) + 0.5;
      const z = Math.floor(i / W) + 0.5;
      const b = this.born.get(i);
      let drop = 0;
      if (b !== undefined) {
        const k = (now - b) / 260;
        if (k >= 1) this.born.delete(i);
        else drop = (1 - k) * (1 - k) * 4;
      }
      if (t === T_WALL) this.place(this.walls, nw++, x, (WALL_H * wk) / 2 + drop, z, 1, wk, 1);
      else if (i === pin) {
        const sw = Math.sin(now / 250) * 0.06;
        this.pinata.position.set(x, BLOCK_H / 2 + 0.03 + Math.abs(sw), z);
        this.pinata.rotation.y = sw;
      } else this.place(this.blocks, nb++, x, (BLOCK_H * bk) / 2 + drop, z, 1, bk, 1);
    }
    this.pinata.visible = pin >= 0;
    // bloques que se encogen al romperse
    this.dying = this.dying.filter((d) => now - d.at < 220);
    for (const d of this.dying) {
      const k = 1 - (now - d.at) / 220;
      this.place(this.blocks, nb++, (d.i % W) + 0.5, (BLOCK_H / 2) * k, Math.floor(d.i / W) + 0.5, k * 1.1, k, k * 1.1, (1 - k) * 1.5);
    }
    this.walls.count = nw;
    this.blocks.count = nb;
    this.walls.instanceMatrix.needsUpdate = true;
    this.blocks.instanceMatrix.needsUpdate = true;
    // bloques dorados con el premio gordo
    if (evOn(s, 'jackpot')) this.blockMat.emissive.setRGB(0.35 + 0.25 * Math.sin(now / 200), 0.25 + 0.2 * Math.sin(now / 200), 0);
    else this.blockMat.emissive.setRGB(0, 0, 0);
  }

  private drawBushes(v: View, s: GameState): void {
    const floor = s.floor ?? [];
    const me = s.players.find((p) => p.id === v.meId && p.alive);
    const mp = me ? (v.posOf?.(me) ?? me) : null;
    const mine = mp ? Math.round(mp.y) * W + Math.round(mp.x) : -1;
    let a = 0;
    let b = 0;
    for (let i = 0; i < floor.length; i++) {
      if (floor[i] !== F_BUSH || s.grid[i] !== 0) continue;
      const sway = Math.sin(v.now / 500 + i) * 0.04;
      // en primera persona, los arbustos pegados a mí se ven translúcidos para no tapar toda la pantalla
      const near = i === mine || (this.fpLive && !!mp && Math.abs((i % W) - mp.x) + Math.abs(Math.floor(i / W) - mp.y) < 1.6);
      const m = near ? this.bushesMine : this.bushes;
      this.place(m, near ? b++ : a++, (i % W) + 0.5 + sway, 0.38, Math.floor(i / W) + 0.5, 1.05, 0.95, 1.05, i);
    }
    this.bushes.count = a;
    this.bushesMine.count = b;
    this.bushes.instanceMatrix.needsUpdate = true;
    this.bushesMine.instanceMatrix.needsUpdate = true;
  }

  private drawPortals(v: View, s: GameState): void {
    const ports = s.portals ?? [];
    const cols = [0xb08aff, 0x4ad8ff, 0xff9a3a, 0x7cff8a, 0xff7ad8, 0xffe14d];
    while (this.portals.length < ports.length) {
      const m = new Mesh(new TorusGeometry(0.34, 0.07, 8, 28), new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
      const disc = new Mesh(new CircleGeometry(0.3, 24), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false }));
      m.add(disc);
      this.portals.push(m);
      this.scene.add(m);
    }
    this.portals.forEach((m, i) => {
      const t = ports[i];
      m.visible = t !== undefined;
      if (t === undefined) return;
      const c = cols[(i >> 1) % cols.length];
      (m.material as MeshBasicMaterial).color.setHex(c).multiplyScalar(2.6);
      ((m.children[0] as Mesh).material as MeshBasicMaterial).color.setHex(c);
      m.position.set((t % W) + 0.5, 0.45 + Math.sin(v.now / 300 + i) * 0.04, Math.floor(t / W) + 0.5);
      m.rotation.y = v.now / 400 + i;
    });
  }

  private puMat(kind: number): MeshLambertMaterial {
    let m = this.puMats.get(kind);
    if (!m) {
      m = new MeshLambertMaterial({ map: tex(puFace(kind)), emissive: 0x000000 });
      this.puMats.set(kind, m);
    }
    return m;
  }

  private drawPowerups(v: View, s: GameState): void {
    while (this.pus.length < s.powerups.length) {
      const m = new Mesh(new BoxGeometry(0.56, 0.56, 0.56), this.puMat(1));
      m.castShadow = true;
      const glow = new Sprite(new SpriteMaterial({ map: this.glowTex, blending: AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
      glow.material.color.setScalar(1.8);
      glow.scale.set(1.3, 1.3, 1);
      this.scene.add(m, glow);
      this.pus.push({ m, glow });
    }
    const hue = (v.now / 4) % 360;
    this.pus.forEach((o, i) => {
      const pu = s.powerups[i];
      o.m.visible = o.glow.visible = !!pu;
      if (!pu) return;
      const mat = this.puMat(pu.kind);
      if (pu.kind >= 6) mat.emissive.setHSL(((hue + pu.kind * 30) % 360) / 360, 0.9, 0.18);
      o.m.material = mat;
      const bob = Math.sin(v.now / 200 + pu.x) * 0.07;
      o.m.position.set(pu.x + 0.5, 0.5 + bob, pu.y + 0.5);
      o.m.rotation.set(0.35, v.now / 600 + pu.x, 0);
      o.glow.position.set(pu.x + 0.5, 0.35, pu.y + 0.5);
      (o.glow.material as SpriteMaterial).opacity = 0.55 + 0.25 * Math.sin(v.now / 180 + pu.y);
    });
  }

  private drawBombs(v: View, s: GameState): void {
    const prevBombs = new Map((v.prev?.bombs ?? []).map((b) => [b.id, b]));
    const ghosts = (v.ghostBombs ?? []).map((g, i) => ({ id: -1 - i, x: g.x, y: g.y, fuse: 999, owner: -1, range: 1 }));
    const list = [...s.bombs, ...ghosts];
    while (this.bombs.length < list.length) {
      const mat = new MeshLambertMaterial({ color: 0x1d1d2b, emissive: 0x000000 });
      const body = new Mesh(new SphereGeometry(0.36, 18, 14), mat);
      body.castShadow = true;
      const fuse = new Mesh(new CylinderGeometry(0.035, 0.035, 0.22, 6), new MeshLambertMaterial({ color: 0xc8a26a }));
      fuse.position.set(0.12, 0.38, 0);
      fuse.rotation.z = -0.5;
      const spark = new Mesh(new SphereGeometry(0.07, 8, 6), new MeshBasicMaterial({ color: 0xffd23f, toneMapped: false }));
      spark.position.set(0.19, 0.5, 0);
      const shine = new Mesh(new SphereGeometry(0.09, 8, 6), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 }));
      shine.position.set(-0.14, 0.16, 0.24);
      const g = new Group();
      g.add(body, fuse, spark, shine);
      this.scene.add(g);
      this.bombs.push({ g, body, spark, mat });
    }
    const frozen = evOn(s, 'freeze');
    const tints: [number, number, number][] = [];
    this.bombs.forEach((o, i) => {
      const b = list[i];
      o.g.visible = !!b;
      if (!b) return;
      const pb = prevBombs.get(b.id);
      const x = pb ? lerp(pb.x, b.x, v.alpha) : b.x;
      const y = pb ? lerp(pb.y, b.y, v.alpha) : b.y;
      const late = b.fuse < sec(0.75);
      const pulse = 1 + Math.sin(v.now / (late ? 40 : 90)) * 0.07;
      const big = b.owner === 0 && b.range >= 5;
      const k = (big ? 1.4 : 1) * pulse;
      o.g.position.set(x + 0.5, 0.36 * k, y + 0.5);
      o.g.scale.setScalar(k);
      // primera persona: la bomba a mis pies taparía toda la pantalla (el radar y el aviso la muestran)
      if (this.fpLive && Math.hypot(this.cam.position.x - (x + 0.5), this.cam.position.z - (y + 0.5)) < 0.75) o.g.visible = false;
      o.mat.color.setHex(frozen ? 0x5a9ad8 : 0x1d1d2b);
      o.mat.emissive.setHex(late && Math.floor(v.now / 80) % 2 ? 0x6a0a0a : 0x000000);
      (o.spark.material as MeshBasicMaterial).color.setHex(Math.floor(v.now / 60) % 2 ? 0xffd23f : 0xff6a00).multiplyScalar(4);
      o.spark.scale.setScalar(1 + Math.random() * 0.6);
      if (big) {
        // la bomba gigante marca su alcance
        for (let d = 1; d <= 4; d++) {
          for (let r = 1; r <= b.range; r++) {
            const tx = b.x + DX[d] * r;
            const ty = b.y + DY[d] * r;
            if (tx < 0 || ty < 0 || tx >= W || ty >= H) break;
            const t = s.grid[ty * W + tx];
            if (t === T_WALL) break;
            tints.push([ty * W + tx, 0xff2020, 0.35 + 0.15 * Math.sin(v.now / 90)]);
            if (t === T_BLOCK) break;
          }
        }
      }
    });
    this.extraTints = tints;
  }
  private extraTints: [number, number, number][] = [];

  private drawFlames(v: View, s: GameState): void {
    const fset = new Set(s.flames.map((f) => f.y * W + f.x));
    let n = 0;
    let sx = 0;
    let sz = 0;
    for (const f of s.flames) {
      const l = fset.has(f.y * W + f.x - 1) || fset.has(f.y * W + f.x + 1);
      const u = fset.has((f.y - 1) * W + f.x) || fset.has((f.y + 1) * W + f.x);
      const horiz = l || !u;
      const vert = u || !l;
      const flick = 1 + Math.sin(v.now / 30 + f.x * 3 + f.y) * 0.12;
      const fade = Math.min(1, f.t / 4);
      const hgt = 0.62 * flick * fade;
      const wx = horiz ? 1 : 0.62;
      const wz = vert ? 1 : 0.62;
      this.place(this.flamesOut, n, f.x + 0.5, hgt / 2, f.y + 0.5, wx * fade, hgt, wz * fade);
      this.place(this.flamesIn, n, f.x + 0.5, hgt * 0.35, f.y + 0.5, wx * 0.5 * fade, hgt * 0.6, wz * 0.5 * fade);
      n++;
      sx += f.x + 0.5;
      sz += f.y + 0.5;
    }
    this.flamesOut.count = this.flamesIn.count = n;
    this.flamesOut.instanceMatrix.needsUpdate = this.flamesIn.instanceMatrix.needsUpdate = true;
    if (n) {
      this.fireLight.position.set(sx / n, 1.2, sz / n);
      this.fireLight.intensity = Math.min(14, 4 + n * 0.6);
      this.fireLight.distance = Math.min(10, 4 + n * 0.3);
    } else this.fireLight.intensity = 0;
  }

  private playerParts(p: Player): PlayerParts {
    let o = this.players.get(p.id);
    if (!o) {
      const mk = () => {
        const sp = new Sprite(new SpriteMaterial({ transparent: true, alphaTest: 0.05, depthWrite: true }));
        sp.center.set(0.5, 0);
        sp.scale.set(1.3, 1.3, 1);
        return sp;
      };
      const spr = mk();
      const trail = [mk(), mk()];
      for (const t of trail) (t.material as SpriteMaterial).depthWrite = false;
      const blobGeo = new PlaneGeometry(0.9, 0.9);
      blobGeo.rotateX(-Math.PI / 2);
      const blob = new Mesh(blobGeo, new MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false }));
      const ringGeo = new RingGeometry(0.3, 0.38, 28);
      ringGeo.rotateX(-Math.PI / 2);
      const ring = new Mesh(ringGeo, new MeshBasicMaterial({ color: SLOT_COLORS[p.slot] ?? '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }));
      const shield = new Mesh(new SphereGeometry(0.62, 18, 12), new MeshBasicMaterial({ color: 0xff9ad0, transparent: true, opacity: 0.25, depthWrite: false }));
      const aura = new Mesh(new SphereGeometry(0.62, 18, 12), new MeshBasicMaterial({ color: 0x39ff14, transparent: true, opacity: 0.25, depthWrite: false }));
      const g = new Group();
      g.add(blob, ring, spr, ...trail, shield, aura);
      this.scene.add(g);
      o = { g, spr, trail, blob, ring, shield, aura };
      this.players.set(p.id, o);
    }
    return o;
  }

  /**
   * Coloca un sprite (hijo de g) en el punto local (lx, ly, lz), pero adelantado hacia la cámara sobre
   * su misma línea de visión y achicado en la misma proporción: en pantalla se ve idéntico, pero ya no
   * se mete en el muro de atrás (antes se cortaban las cabezas). Lo que está delante lo sigue tapando.
   */
  private toCam(g: Object3D, spr: Object3D, lx: number, ly: number, lz: number, sx: number, sy: number): void {
    const SHIFT = this.fpLive ? 0 : 0.8;
    const c = this.cam.position;
    const wx = g.position.x + lx, wy = g.position.y + ly, wz = g.position.z + lz;
    const dx = c.x - wx, dy = c.y - wy, dz = c.z - wz;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const k = SHIFT / dist;
    spr.position.set(lx + dx * k, ly + dy * k, lz + dz * k);
    const f = 1 - k;
    spr.scale.set(sx * f, sy * f, 1);
  }

  private drawPlayers(v: View, s: GameState): void {
    const prevPlayers = new Map((v.prev?.players ?? []).map((p) => [p.id, p]));
    const seen = new Set<number>();
    const ghostA = evOn(s, 'ghost') ? 0.55 + 0.15 * Math.sin(v.now / 150) : 1;
    for (const p of s.players) {
      seen.add(p.id);
      const o = this.playerParts(p);
      let x = p.x;
      let y = p.y;
      const ext = p.alive ? v.posOf?.(p) : null;
      if (ext) ({ x, y } = ext);
      else {
        const pp = prevPlayers.get(p.id);
        if (pp && Math.abs(pp.x - p.x) + Math.abs(pp.y - p.y) < 1.5) {
          x = lerp(pp.x, p.x, v.alpha);
          y = lerp(pp.y, p.y, v.alpha);
        }
      }
      const flip = p.facing === 3;
      const map = tex(charSprite(p.char, flip));
      const sm = o.spr.material as SpriteMaterial;
      if (sm.map !== map) { sm.map = map; sm.needsUpdate = true; }
      o.g.position.set(x + 0.5, 0, y + 0.5);
      if (!p.alive) {
        const age = s.tick - p.deadAt;
        const life = sec(1.2);
        const show = p.deadAt >= 0 && age <= life;
        o.g.visible = show;
        if (!show) continue;
        const k = age / life;
        sm.opacity = Math.max(0, 1 - k);
        sm.rotation = k * 7; // sale girando
        this.toCam(o.g, o.spr, 0, k * 1.2 + Math.sin(k * Math.PI) * 0.4, 0, 1.3 * (1 + k * 0.3), 1.3 * (1 + k * 0.3));
        o.blob.visible = o.ring.visible = o.shield.visible = o.aura.visible = false;
        for (const t of o.trail) t.visible = false;
        continue;
      }
      if (this.fpLive && p.id === v.meId) {
        o.g.visible = false; // en primera persona no me veo a mí mismo
        continue;
      }
      o.g.visible = true;
      o.blob.visible = o.ring.visible = true;
      const bob = p.moving && p.stun === 0 ? Math.abs(Math.sin(v.now / 85)) * 0.08 : 0;
      const lift = p.fly > 0 ? 0.4 : 0;
      const vis = (p.hide > 0 ? (p.id === v.meId ? 0.45 : 0.07 + Math.abs(Math.sin(v.now / 300)) * 0.06) : 1) * ghostA;
      const blink = p.invuln > 0 && Math.floor(v.now / 70) % 2 ? 0.45 : 1;
      sm.opacity = vis * blink;
      if (Math.abs(sm.rotation) > 1) sm.rotation = 0; // venía girando de su muerte
      // "jugo": aparece con rebote, salta al usar su poder, se estira al caminar y se inclina al avanzar
      const now = v.now;
      const j = this.juice.get(p.id);
      const pop = j && now - j.born < 380 ? Math.sin(((now - j.born) / 380) * Math.PI * 1.25) * 0.35 + (now - j.born) / 380 : 1;
      const born = j && now - j.born < 380 ? Math.min(1.2, pop) : 1;
      const hop = j && now - j.hop < 320 ? Math.sin(((now - j.hop) / 320) * Math.PI) * 0.45 : 0;
      const walk = p.moving && p.stun === 0 ? Math.sin(now / 85) : 0;
      const sq = 1 + walk * 0.06;
      const lean = p.moving && p.stun === 0 ? (p.facing === 4 ? -0.09 : p.facing === 3 ? 0.09 : 0) + walk * 0.04 : 0;
      sm.rotation += (lean - sm.rotation) * 0.25;
      if (p.stun > 0) sm.rotation = Math.sin(now / 60) * 0.12; // mareado
      this.toCam(o.g, o.spr, 0, 0.02 + bob * 0.5 + lift + hop, 0.08, 1.3 * born * (2 - sq), 1.3 * born * sq);
      (o.blob.material as MeshBasicMaterial).opacity = vis;
      (o.ring.material as MeshBasicMaterial).opacity = 0.9 * vis;
      o.blob.position.y = 0.012;
      o.ring.position.y = 0.016;
      // estela de velocidad
      o.trail.forEach((t, i) => {
        t.visible = p.boost > 0;
        if (!t.visible) return;
        const tm = t.material as SpriteMaterial;
        if (tm.map !== map) { tm.map = map; tm.needsUpdate = true; }
        tm.opacity = vis * 0.18 * (2 - i);
        const dx = p.facing === 3 ? 1 : p.facing === 4 ? -1 : 0;
        const dz = p.facing === 1 ? 1 : p.facing === 2 ? -1 : 0;
        this.toCam(o.g, t, dx * 0.22 * (i + 1), 0.02 + bob + lift, 0.08 + dz * 0.22 * (i + 1), 1.3, 1.3);
      });
      o.shield.visible = p.shield > 0;
      if (o.shield.visible) {
        o.shield.position.y = 0.55 + bob;
        (o.shield.material as MeshBasicMaterial).opacity = 0.2 + Math.sin(v.now / 120) * 0.08;
      }
      o.aura.visible = p.char === 'ben' && p.invuln > 0;
      o.aura.position.y = 0.55;
    }
    for (const [id, o] of this.players) {
      if (!seen.has(id)) {
        this.scene.remove(o.g);
        this.players.delete(id);
      }
    }
  }

  /** Avisos de los eventos (casillas que se iluminan) y sus objetos 3D. */
  private drawEvent(v: View, s: GameState): void {
    const ev = s.ev;
    const list: [number, number, number][] = [...this.extraTints];
    const now = v.now;
    const floor = s.floor ?? [];
    const board = (color: number, a: number) => { for (let i = 0; i < W * H; i++) if (floor[i] !== F_VOID && s.grid[i] !== T_WALL) list.push([i, color, a]); };
    let rockN = 0;
    const rock = (x: number, y: number, z: number, r: number, rot: number) => {
      while (this.rocks.length <= rockN) {
        const m = new Mesh(new DodecahedronGeometry(0.4, 1), new MeshLambertMaterial({ color: 0x7a6a5a, flatShading: true }));
        m.castShadow = true;
        this.scene.add(m);
        this.rocks.push(m);
      }
      const m = this.rocks[rockN++];
      m.visible = true;
      m.position.set(x, y, z);
      m.scale.setScalar(r / 0.4);
      m.rotation.set(rot, rot * 0.7, 0);
    };
    this.tornado.visible = false;
    if (evOn(s, 'slowmo')) board(0x1a3a55, 0.5);
    if (evOn(s, 'paralysis')) board(0x3a3510, 0.6);
    if (evOn(s, 'truce')) board(0x202020, 0.6);
    if (evOn(s, 'rink')) board(0x2a4a5a, 0.5 + 0.1 * Math.sin(now / 300));
    if (ev) {
      const warn = s.tick <= ev.boom && ev.boom > ev.at;
      const left = ev.boom - s.tick;
      const pulse = 0.5 + 0.5 * Math.sin(now / (left < sec(0.8) ? 50 : 110));
      const since = s.tick - ev.boom;
      const RED = ['meteor', 'sniper', 'firecross', 'lavariver', 'boulder', 'carpet', 'fireworks', 'blockbombs', 'trap'];
      if (warn) {
        const color = RED.includes(ev.kind) ? 0xff2a1a : ev.kind === 'grow' ? 0xc07a30 : ev.kind === 'storm' ? 0x5ac8ff : ev.kind === 'tempwalls' ? 0x8a90d0 : 0;
        if (color) for (const t of ev.tiles) list.push([t, color, 0.35 + 0.45 * pulse]);
      }
      // meteoritos que caen del cielo
      if (warn && ev.kind === 'meteor' && left < sec(0.7)) {
        const k = 1 - left / sec(0.7);
        for (const t of ev.tiles) rock((t % W) + 0.5 + (1 - k) * 2, 0.4 + (1 - k) * 9, Math.floor(t / W) + 0.5 - (1 - k) * 2, 0.36, now / 100);
      }
      if (!warn && (ev.kind === 'carpet' || ev.kind === 'fireworks') && s.tick < ev.until) {
        const step = ev.kind === 'carpet' ? sec(0.2) : sec(0.35);
        ev.tiles.forEach((t, i) => { if (i * step > since) list.push([t, 0xff2a1a, 0.25 + 0.2 * pulse]); });
      }
      if (ev.kind === 'boulder' && !warn && s.tick < ev.until) {
        const f = since / sec(0.18);
        const i = Math.min(ev.tiles.length - 1, Math.floor(f));
        const t = ev.tiles[i];
        if (t !== undefined) rock((t % W) + 0.5 + DX[ev.dir] * (f - i - 0.5), 0.46, Math.floor(t / W) + 0.5, 0.46, -f * 1.6 * (DX[ev.dir] || 1));
      }
      if (ev.kind === 'tornado' && ev.tiles.length && s.tick < ev.until) {
        const t = ev.tiles[0];
        this.tornado.visible = true;
        this.tornado.position.set((t % W) + 0.5, 0, Math.floor(t / W) + 0.5);
        this.tornado.rotation.y = now / 90;
        this.tornado.children.forEach((c, k) => {
          c.position.x = Math.sin(now / 120 + k) * 0.06;
          ((c as Mesh).material as MeshBasicMaterial).opacity = warn ? 0.3 + 0.3 * pulse : 0.85;
        });
      }
      if (ev.kind === 'floorlava' && s.tick < ev.until) {
        const ph = warn ? 0 : Math.floor(since / sec(1.2)) + 1;
        const tLeft = warn ? left : sec(1.2) - (since % sec(1.2));
        if (ph < 4 && tLeft < sec(0.9)) {
          for (let i = 0; i < W * H; i++) if (s.grid[i] === 0 && floor[i] !== F_VOID && ((i % W) + Math.floor(i / W)) % 2 === ph % 2) list.push([i, 0xff5a14, 0.3 + 0.35 * pulse]);
        }
      }
    }
    for (let i = rockN; i < this.rocks.length; i++) this.rocks[i].visible = false;
    // casillas iluminadas (mezcla aditiva: el color hace de intensidad)
    const n = Math.min(list.length, W * H * 2);
    for (let k = 0; k < n; k++) {
      const [t, c, a] = list[k];
      this.place(this.tints, k, (t % W) + 0.5, 0.02 + k * 0.00001, Math.floor(t / W) + 0.5);
      this.col.setHex(c).multiplyScalar(Math.max(0, Math.min(1, a)));
      this.tints.setColorAt(k, this.col);
    }
    this.tints.count = n;
    this.tints.instanceMatrix.needsUpdate = true;
    if (this.tints.instanceColor) this.tints.instanceColor.needsUpdate = true;
  }
}

export type World3DCtor = new (canvas: HTMLCanvasElement) => World3D;
