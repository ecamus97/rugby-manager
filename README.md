# Rugby Manager

Simulador y manager de rugby con las principales ligas del mundo y los torneos internacionales. Tiene modo carrera y modo libre, y los partidos se pueden ver en una cancha 2D animada.

## Competencias

| Zona | Competencias |
|---|---|
| Europa | Top 14 (con barrage), Gallagher Premiership, United Rugby Championship, Investec Champions Cup (grupos + octavos) |
| Hemisferio sur y Japón | Super Rugby Pacific, Currie Cup, Japan Rugby League One |
| Sudamérica | Súper Rugby Américas (Selknam, Pampas, Dogos XV, Tarucas, Capibaras, Peñarol, Cobras, Yacaré) |
| Selecciones | Rugby World Cup (cada 4 años: 2027, 2031…, 24 equipos) con clasificatorios regionales y repechaje, Seis Naciones, The Rugby Championship, Nations Championship y Nations Cup (años pares, armadas con el ranking mundial), Sudamericano |

78 clubes, 29 selecciones (incluida Argentina XV) y unos 3.400 jugadores. Hay alrededor de 580 jugadores **reales** (según información disponible hasta mediados de 2026, así que puede haber errores o transferencias recientes) y el resto son generados con nombres según su país. Están en `src/data/realPlayers.ts`, una línea por jugador, fáciles de corregir.

Hay un **ranking mundial** de selecciones que se actualiza con cada test match, con una fórmula parecida a la de World Rugby. Los 12 primeros (6 europeos contra 6 del resto) juegan el Nations Championship: cada uno se enfrenta a los 6 del otro grupo y después hay finales por posición (1° vs 1° por el título, y así hasta el 11-12). Los 12 siguientes juegan la Nations Cup, con el mismo formato pero solo con final.

**Clasificación al Mundial:** para 2027 se usan los 24 clasificados reales. Desde 2031 clasifican directo los 16 que llegan a octavos del Mundial anterior más el anfitrión. La temporada anterior al Mundial se juegan los clasificatorios: Europa (2 cupos), Pacífico y Norteamérica (2), Sudamérica (1) y África y Asia (1). El que sale siguiente en cada región va a un repechaje final que completa los 24. World Rugby todavía no definió el sistema para 2031, así que este se basa en el de 2027.

## Modo carrera

- Eliges cualquier club de las 8 ligas. La directiva fija objetivos según el nivel del plantel, y si su confianza se cae te despiden y te llegan ofertas de clubes más chicos.
- **Plantel y alineación** de 23. Los lesionados, suspendidos y **convocados a su selección** no juegan: en las ventanas internacionales te quedas sin tus figuras.
- **Táctica**: estilo de ataque, juego con el pie, tipo de defensa, qué hacer con los penales, ritmo y uso de la banca.
- **Entrenamiento**: intensidad y enfoque (ataque, defensa, formaciones fijas, físico, pateo). Los jóvenes progresan hacia su potencial y los veteranos decaen.
- **Fichajes**: el libro de pases abre en pretemporada y en enero, con traspaso y sueldo negociados. Los agentes libres se fichan en cualquier momento. Llegan ofertas por tus jugadores y puedes renovar o liberar. El Top 14 y la Premiership tienen tope salarial.
- **Finanzas**: sponsor a elegir entre tres ofertas (fijo, bono por victoria o bono por objetivo), precio de la entrada, TV, merchandising, sueldos y premios.
- **Infraestructura**: estadio, centro de entrenamiento, academia (juveniles cada temporada) y departamento médico.
- Las temporadas son continuas: envejecimiento, retiros, contratos que vencen, juveniles e historial de títulos.

## Modo libre

- Simula la temporada mundial semana a semana o completa y mira en vivo cualquier partido.
- Incluye una base de jugadores con buscador por nombre, país, puesto y club.
- **Torneos personalizados** con clubes o selecciones: liga, liga ida y vuelta, liga con semifinales o eliminación directa (con byes).

## Motor de partido

Simula acción por acción: fases de ruck, quiebres, knock-ons, robos, penales (a los palos, a touch o tap), lineouts con maul, scrums dominantes, box kicks, 50:22, drops, tries penales, amarillas (10 minutos), rojas, lesiones, cambios según el cansancio y alargue en eliminatorias. Los puntos siguen el sistema de bonus estándar. Un partido promedia unos 50 puntos y 5 o 6 tries, y en vivo puedes hacer cambios y modificar la táctica.

## Desarrollo

```bash
npm install
npm run dev
npm test                                   # tests de la simulación
npm run build
npx vite-node scripts/calib.ts 80 75 300   # calibrar el motor: nivel A, nivel B, partidos
npx vite-node scripts/season.ts 2          # simular temporadas completas
```

En la consola del navegador, `rugby.w` es el mundo en curso.

```
src/data/     equipos, competencias y calendario, jugadores reales, nombres
src/sim/      motor de partido, jugadores, mundo y temporadas, modo carrera
src/render/   cancha 2D
src/ui/       componentes HTML
src/main.ts   pantallas y navegación
```

## Publicar

En cada push a `main`, el workflow `.github/workflows/deploy.yml` corre los tests, compila y publica en GitHub Pages. Hay que activarlo una vez en **Settings → Pages → Source: GitHub Actions**. El juego queda en `https://ecamus97.github.io/rugby-manager/`.
