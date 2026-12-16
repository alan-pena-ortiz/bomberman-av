# Kabum Party 💣

Juego arcade de bombas online con 25 personajes originales, solo para uso interno (no se publica en ninguna tienda).
Es una **PWA**: se abre en Safari del iPhone y se agrega a la pantalla de inicio. No necesita Mac ni cuenta de Apple Developer.

## Cómo jugar en el iPhone

1. Abre la URL del servidor (Render) en **Safari**.
2. Toca **Compartir → Agregar a inicio**. Se abre en pantalla completa como una app.
3. Elige personaje y:
   - **Jugar vs bots**: sin internet, de 1 a 3 bots.
   - **Crear sala online**: te da un código de 4 letras. Toca **Invitar** para mandar el link.
   - **Unirse**: escribe el código de tu amigo.
4. El anfitrión 👑 puede agregar bots e inicia la partida.

**Controles:** joystick a la izquierda (aparece donde pongas el pulgar), 💣 bomba y botón de habilidad a la derecha.
En computadora: flechas/WASD, `Espacio` = bomba, `Shift` = habilidad.

## Reglas

- Cada jugador tiene **3 vidas por ronda**. Al morir reapareces a los 2 s en un lugar seguro, con 2.5 s de invulnerabilidad, y conservas tus power-ups.
- Gana la ronda el último que conserve vidas, y gana la partida quien gane **2 rondas**.
- Al minuto 1:40 empieza la **muerte súbita**: los muros se cierran desde los bordes y ya no se reaparece.
- Power-ups: 💣 +1 bomba · 🔥 +alcance · ⚡ velocidad · 👢 patear bombas.

## Personajes (25)

Todos son originales de este juego.

| Personaje | Qué es | Habilidad |
|---|---|---|
| Pip | Rana saltarina | Salta 2 casillas por encima de lo que sea |
| Gomi | Blob de chicle | Deja una bomba hasta 3 casillas adelante |
| Rolo | Armadillo | Bomba rodante |
| Torti | Tortuga tímida | Caparazón: invulnerable 2.5 s |
| Glub | Pez astronauta | Burbuja que aguanta una explosión |
| Zum | Abeja veloz | Vuela sobre bloques y bombas |
| Roco | Gólem de piedra | Rompe de un golpe hasta 2 bloques enfrente |
| Volt | Robotito | Bomba que explota en menos de 1 s |
| Chomp | Monstruo glotón | Se come el power-up más cercano |
| Tiko | Conejo nervioso | Pánico: corre mucho más rápido 3 s |
| Dino | Dinosaurio bebé | Berrinche: patea lejos las bombas que lo rodean |
| Ulu | Búho hipnotista | Paraliza 1.5 s a quien esté cerca |
| Zigzag | Mago aprendiz | Portal a un lugar seguro |
| Cami | Camaleona | Camuflaje: casi invisible 4 s (los bots no la ven) |
| Luki | Mapache ladrón | Botín: power-up al azar |
| Nevado | Yeti | Rugido que rompe todos los bloques a su alrededor |
| Mecha | Petardo con patas | Detona al instante todas sus bombas |
| Palomo | Paloma piloto | Suelta una bomba extra sobre el rival más cercano |
| Prisma | Unicornio | Rayo arcoíris que paraliza en línea recta |
| Toro | Torito bravo | Embestida: se lanza 3 casillas |
| Tuerca | Castor ingeniero | Desarma bombas enemigas cercanas |
| Zaz | Zorro tramposo | Intercambia lugar con el rival más cercano |
| Ardi | Ardilla voladora | Planea 3 casillas por encima de lo que sea |
| Sir Lata | Caballero de hojalata | Armadura: invulnerable 3.5 s |
| Bruma | Espíritu de niebla | Atraviesa bloques y bombas 3 s |

## Desarrollo

```bash
npm install
npm run dev        # build + servidor en http://localhost:3000
npm test           # pruebas del motor, bots y sprites
npm run typecheck
```

### Arquitectura

- `src/shared/`: motor de juego determinista (60 ticks/s), IA de bots y protocolo. Cliente y servidor usan el mismo código.
- `src/server/`: Node + WebSockets. El servidor es **autoritativo**: corre la simulación, maneja las salas con código y los bots.
- `src/client/`: Canvas 2D. Sprites 32×32 dibujados en código con figuras simples (`chars.ts`), sonidos con WebAudio, controles táctiles y
  predicción de tu propio movimiento e interpolación de los demás (para que se vea fluido a pesar de la latencia).
- `public/`: HTML, CSS, manifiesto PWA y service worker.

## Desplegar en Render

El repo incluye `render.yaml`. En Render: **New → Blueprint**, conecta este repo y listo.
En el plan gratis, el servidor se duerme tras 15 minutos sin uso: la primera visita puede tardar ~1 minuto en despertarlo.
Jugar vs bots funciona aunque el servidor duerma, si la app ya se abrió antes (caché offline).

## App nativa de iOS (más adelante)

Cuando haya cuenta de Apple Developer, se puede envolver la PWA con Capacitor y compilarla en GitHub Actions
(runners macOS) para distribuirla por TestFlight, sin necesidad de Mac.
