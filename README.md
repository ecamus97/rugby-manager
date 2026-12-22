# Rugby Manager

Simulador y manager de rugby con las principales ligas del mundo y los torneos internacionales. Tiene modo carrera y modo libre, y los partidos se pueden ver en una cancha 2D animada.

## Competencias

| Zona | Competencias |
|---|---|
| Europa | Top 14 (con barrage), Gallagher Premiership, United Rugby Championship, Investec Champions Cup (grupos + octavos) |
| Hemisferio sur y Japón | Super Rugby Pacific, Currie Cup, Japan Rugby League One |
| Sudamérica | Súper Rugby Américas (Selknam, Pampas, Dogos XV, Tarucas, Capibaras, Peñarol, Cobras, Yacaré) |
| Amateur (planteles ficticios) | Top 14 de la URBA (Argentina), Top 10 ARUSA y Segunda Nacional (Chile), con ascenso y descenso entre las dos divisiones chilenas (el último baja directo y sube el primero de la Segunda, y el 9° juega un repechaje con el 2° de la Segunda) |
| Selecciones | Rugby World Cup (cada 4 años: 2027, 2031…, 24 equipos) con clasificatorios regionales y repechaje, Seis Naciones, The Rugby Championship, Nations Championship y Nations Cup (años pares, armadas con el ranking mundial), Sudamericano |

112 clubes, 43 selecciones (incluida Argentina XV) y unos 3.700 jugadores. Hay alrededor de 580 jugadores **reales** (según información disponible hasta mediados de 2026, así que puede haber errores o transferencias recientes) y el resto son generados con nombres según su país. Están en `src/data/realPlayers.ts`, una línea por jugador, con su nivel, potencial y los 9 atributos.

**Planteles reales 2026/27:** los clubes de Top 14, Premiership, URC, Super Rugby Pacific, League One y los Cheetahs usan sus planteles de [all.rugby](https://all.rugby/clubs/) (revisados en diciembre de 2026, unos 3.200 jugadores). Los jugadores que no estaban en la base traen un nivel estimado por club y edad. Vannes reemplaza a Montauban en el Top 14 y Moana Pasifika ya no está en el Super Rugby.

**Editar la base desde una planilla:** descarga la planilla de jugadores reales como CSV (solo la pestaña Jugadores) y corre `npm run import-players ruta/al/archivo.csv`. El script reescribe `src/data/realPlayers.ts` y avisa de filas con códigos o valores que no sirven. Si una fila tiene los 9 atributos se usan tal cual; si no, se generan a partir del nivel. Los cambios se ven en partidas nuevas.

Hay un **ranking mundial** de selecciones que se actualiza con cada test match, con una fórmula parecida a la de World Rugby. Los 12 primeros (6 europeos contra 6 del resto) juegan el Nations Championship: cada uno se enfrenta a los 6 del otro grupo y después hay finales por posición (1° vs 1° por el título, y así hasta el 11-12). Los 12 siguientes juegan la Nations Cup, con el mismo formato pero solo con final.

**Clasificación al Mundial:** para 2027 se usan los 24 clasificados y los grupos reales del sorteo. Desde 2031 clasifican directo los 2 primeros de cada grupo del Mundial anterior y el anfitrión, y el resto sale del mismo sistema que se usó para 2027, la temporada anterior al Mundial:
- **Europa (Rugby Europe Championship):** 8 equipos en 2 grupos de 4; los 2 primeros de cada grupo van al Mundial y el 5° va al Torneo de Repechaje Final.
- **Pacífico (Pacific Nations Cup):** 6 equipos en 2 zonas, semifinales cruzadas y final; las 3 mejores selecciones sin cupo van al Mundial y la 4ª juega el repechaje contra Sudamérica 2.
- **Sudamérica:** 4 equipos, semifinales, final y 3° puesto de ida y vuelta; el campeón va al Mundial, el 2° al repechaje con el Pacífico y el 3° al Torneo de Repechaje Final.
- **África (Rugby Africa Cup):** 8 equipos en eliminación directa; el campeón va al Mundial y el finalista juega contra Asia 2.
- **Asia (Asia Rugby Championship):** 4 equipos todos contra todos; el 1° va al Mundial y el 2° juega contra África 2.
- **Torneo de Repechaje Final:** cuadrangular entre Europa 5, Sudamérica 3, el ganador de Asia/África y el perdedor de Pacífico/Sudamérica; el ganador completa los 24.

El sorteo del Mundial usa 4 bombos de 6 según el ranking (uno de cada bombo por grupo, el anfitrión en el Grupo A). Para poder clasificar se sumaron 14 selecciones: Bélgica, Países Bajos, Alemania, Suiza, Kenia, Argelia, Uganda, Senegal, Marruecos, Costa de Marfil, Emiratos Árabes Unidos, Corea del Sur, Sri Lanka y Malasia.

## Modo carrera

- Eliges cualquier club de las 8 ligas. La directiva fija objetivos según el nivel del plantel, y si su confianza se cae te despiden y te llegan ofertas de clubes más chicos.
- **Selección (opcional):** al crear la carrera, o después en la pestaña País, puedes dirigir también una selección. La federación tiene su propio presupuesto (aporte anual según el tamaño del país, entradas y TV de los test matches) y su propia confianza en ti, con objetivos de ranking, Mundial y clasificación. En la pestaña País:
  - **Infraestructura:** centro de alto rendimiento (los elegibles jóvenes progresan más), academia nacional (más y mejores juveniles), medicina deportiva (lesiones más cortas) y análisis de rendimiento (la selección rinde más).
  - **Programas:** Selección Sub-20 y concentraciones extra, que se pagan del presupuesto.
  - **Juveniles:** cada temporada la academia gradúa juveniles elegibles, que pasan a clubes del país o quedan libres; puedes becarlos para subirles el potencial.
  - **Convocatoria y táctica** de cada test match. Cuando el club y la selección juegan la misma semana, juegas los dos partidos.
- **Plantel y alineación** de 23. Los lesionados, suspendidos y **convocados a su selección** no juegan: en las ventanas internacionales te quedas sin tus figuras.
- **Táctica**: estilo de ataque, juego con el pie, tipo de defensa, qué hacer con los penales, ritmo y uso de la banca.
- **Entrenamiento**: intensidad y enfoque (ataque, defensa, formaciones fijas, físico, pateo). Los jóvenes progresan hacia su potencial y los veteranos decaen.
- **Fichajes**: el libro de pases abre en pretemporada y en enero, con traspaso y sueldo negociados. Los agentes libres se fichan en cualquier momento. Llegan ofertas por tus jugadores y puedes renovar o liberar. El Top 14 y la Premiership tienen tope salarial.
- **Finanzas**: sponsor a elegir entre tres ofertas (fijo, bono por victoria o bono por objetivo), precio de la entrada, TV, merchandising, sueldos y premios.
- **Infraestructura**: estadio, centro de entrenamiento, academia (juveniles cada temporada) y departamento médico.
- **Objetivos con prioridad:** la directiva (y la federación) fija varios objetivos por temporada con prioridad alta, media o baja: liga, copa europea, finanzas y cantera en el club; ranking, Mundial o clasificación, torneo principal y presupuesto en la selección.
- **Despidos, renuncias y reputación:** si la confianza se derrumba te despiden, incluso a mitad de temporada. Puedes renunciar al club o a la selección cuando quieras. Tu reputación como entrenador (⭐) sube con objetivos cumplidos y títulos y baja con fracasos y despidos, y define qué clubes y selecciones sin entrenador te quieren contratar. Sin club puedes seguir solo con la selección, y sin ningún equipo puedes esperar ofertas mientras el mundo sigue jugándose.
- Las temporadas son continuas: envejecimiento, retiros, contratos que vencen, juveniles e historial de títulos.
- **Camadas por país:** cada selección tiene una generación juvenil que va y viene (hay épocas con camadas doradas y otras flojas) y los países que no son potencia mejoran de a poco con los años. Los juveniles crecen hacia su potencial (unos 3-4 puntos por año hasta los 21) y ningún país se queda sin jugadores.

## Modo libre

- Simula la temporada mundial semana a semana o completa y mira en vivo cualquier partido.
- Incluye una base de jugadores con buscador por nombre, país, puesto y club.
- **Torneos personalizados** con clubes o selecciones: liga, liga ida y vuelta, liga con semifinales o eliminación directa (con byes).

## Motor de partido

Simula acción por acción: fases de ruck, quiebres, knock-ons, robos, penales (a los palos, a touch o tap), lineouts con maul, scrums dominantes, box kicks, 50:22, drops, tries penales, amarillas (10 minutos), rojas, lesiones, cambios según el cansancio y alargue en eliminatorias. Los puntos siguen el sistema de bonus estándar. Un partido promedia unos 50 puntos y 5 o 6 tries, y en vivo puedes hacer cambios y modificar la táctica.

En la cancha 2D cada fase se arma con una jugada según quién carga: pick and go, pases cortos entre forwards, la pelota por la línea, pase saltado, rulo, cruce, crash ball o lado ciego. El ruck siguiente queda donde tacklearon al carrier, y los jugadores con amarilla o roja salen a la banda (arriba de la cancha se ve quién está afuera y cuántos minutos le faltan).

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
