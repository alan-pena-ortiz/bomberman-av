// Paquete aparte con Three.js: solo se descarga si se activa el modo 3D.
import { World3D } from './world3d.ts';

(window as unknown as { CNB3D: typeof World3D }).CNB3D = World3D;
