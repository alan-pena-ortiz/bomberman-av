# CN Bomber 💣

Bomberman online con personajes de Cartoon Network, solo para uso interno (no se publica en ninguna tienda).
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

| Personaje | Serie | Habilidad |
|---|---|---|
| Finn | Hora de Aventura | Salta 2 casillas por encima de lo que sea |
| Jake | Hora de Aventura | Deja una bomba hasta 3 casillas adelante |
| Gumball | El increíble mundo de Gumball | Bomba rodante |
| Ben | Ben 10 | Omnitrix: invulnerable 2.5 s |
| Steven | Steven Universe | Burbuja que aguanta una explosión |
| Bombón | Las Chicas Superpoderosas | Vuela sobre bloques y bombas |
| Bellota | Las Chicas Superpoderosas | Rompe de un golpe hasta 2 bloques enfrente |
| Dexter | El laboratorio de Dexter | Bomba que explota en menos de 1 s |
| Chowder | Chowder | Se come el power-up más cercano |
| Coraje | Coraje, el perro cobarde | Pánico: corre mucho más rápido 3 s |
| Blue | La mansión Foster | Patea lejos las bombas que lo rodean |
| Mandy | Billy y Mandy | Paraliza 1.5 s a quien esté cerca |
| Puro Hueso | Billy y Mandy | Se teletransporta a un lugar seguro |
| Jerry | Tom y Jerry | Casi invisible 4 s (los bots no lo ven) |
| Scooby-Doo | Scooby-Doo | Scooby galleta: power-up al azar |
| Shaggy | Scooby-Doo | Rompe todos los bloques a su alrededor |
| Número 1 | KND | Detona al instante todas sus bombas |
| Número 2 | KND | Suelta una bomba extra sobre el rival más cercano |
| Número 3 | KND | Rayo que paraliza en línea recta |
| Número 4 | KND | Embestida: se lanza 3 casillas |
| Número 5 | KND | Desarma bombas enemigas cercanas |
| Rigby | Un show más | Intercambia lugar con el rival más cercano |
| Mordecai | Un show más | Planea 3 casillas por encima de lo que sea |
| Skips | Un show más | Inmortal: invulnerable 3.5 s |
| Fantasmín | Un show más | Atraviesa bloques y bombas 3 s |

## Desarrollo

```bash
npm install
npm run dev        # build + servidor en http://localhost:3000
npm test           # pruebas del motor, bots y sprites
npm run typecheck
```

### Arquitectura

- `src/shared/`: motor de juego determinista (20 ticks/s), IA de bots y protocolo. Cliente y servidor usan el mismo código.
- `src/server/`: Node + WebSockets. El servidor es **autoritativo**: corre la simulación, maneja las salas con código y los bots.
- `src/client/`: Canvas 2D. Pixel art generado en código (`pixeldata.ts`), sonidos con WebAudio, controles táctiles y
  predicción de tu propio movimiento en el cliente (para que responda rápido a pesar de la latencia).
- `public/`: HTML, CSS, manifiesto PWA y service worker.

## Desplegar en Render

El repo incluye `render.yaml`. En Render: **New → Blueprint**, conecta este repo y listo.
En el plan gratis, el servidor se duerme tras 15 minutos sin uso: la primera visita puede tardar ~1 minuto en despertarlo.
Jugar vs bots funciona aunque el servidor duerma, si la app ya se abrió antes (caché offline).

## App nativa de iOS (más adelante)

Cuando haya cuenta de Apple Developer, se puede envolver la PWA con Capacitor y compilarla en GitHub Actions
(runners macOS) para distribuirla por TestFlight, sin necesidad de Mac.
