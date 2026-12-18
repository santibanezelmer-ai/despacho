# Roadmap

- [x] Corregir llegada de enlaces de recuperación a la portada: navegación y formulario comprobados localmente, pruebas automatizadas aprobadas; correo preparado sin desplegar.
- [ ] Verificar nuevo correo en iOS: espera autorización para publicar frontend/desplegar el ajuste del correo y una prueba con el titular.

- [x] Revisar recorridos del correo por lectura: invitación individual/reenvío/lote, activación/WhatsApp, autenticación, alertas, RPCs y reportes; conteo de lote corregido, 39 pruebas aprobadas, sin modificar históricos ni configuración. Sin envío/recepción real; cambio de frontend pendiente de publicación.
- [x] Corregir bloqueo confirmado de invitaciones y códigos de activación: canal administrativo existente separado del bloqueo de reportes; 36 pruebas aprobadas y tres funciones afectadas desplegadas, sin correo real de prueba. Recepción de un nuevo correo no verificada.
- [x] Preparar acceso temporal de reportes: tokens SHA-256 de 256 bits, consulta/PDF sin sesión, administración y auditoría; servicio y SQL aislados en docs/prepared, sin aplicar SQL al destino ni desplegar.
- [x] Incorporar control propio compartido contra abuso, autorizado por Susana: límites por origen y enlace con bloqueo temporal, pruebas concurrentes locales.
- [x] Instalar y probar acceso real autorizado: respaldo 20-nov-2026 13:13 UTC y opción de restauración confirmados por Susana; SQL y función instalados, permisos heredados de tablas nuevas retirados; una emisión/consulta/PDF/revocación real de Entre Lagos 2026-10 verificada desde vista previa, 30 pruebas y PDF Deno aprobados; enlace revocado, auditoría y 15 días comprobados, sin correo ni cron.
- [ ] Publicar frontend del acceso seguro y comprobar dominio oficial: requiere pulsar Actualizar en publicación; no hay herramienta para publicar en esta sesión. Sitio oficial aún no incluye rutas nuevas. Alcance de registros externos no observable totalmente; no certificar ausencia de capturas de terceros.

- [x] Rediseñar PDF ejecutivo y entregar vista previa de octubre 2026: dos páginas revisadas visualmente, descarga con sesión real de Entre Lagos y 16 pruebas aprobadas; sin escrituras, cron, envíos ni publicación.

- [x] Preparar reporte mensual por organización con Resend: 5 pruebas aprobadas y función desplegada; simulación autenticada con datos reales de 3 organizaciones y 7 destinatarios, sin enviar correos; acceso sin autorización rechazado (401).
- [ ] Activar reporte mensual: bloqueado hasta autorización expresa de Susana; dominio principal verificado, sin DNS nuevo, sin cron ni envíos.
- [x] Preparar reporte ampliado, plantillas, vistas previas y PDF; campos reales verificados, pruebas y presentación revisadas; sin migraciones, despliegues ni envíos.
- [ ] Verificar reporte mensual con sesión propia y logotipo en dominio oficial: pendiente de iniciar sesión y autorización para desplegar; recepción de correo pendiente de autorización expresa de envío.

- [x] Portada Fase 2 en vista previa: 5 módulos oficiales, portada nueva, Entre Lagos, formulario único, botones unificados, teléfono sin superposiciones, banner limpio; 5 pruebas y envío real verificados.
- [x] Cierre Fase 2 en vista previa: banner con logotipo oficial, consola más grande en computadora, asistente dentro de la barra inferior del teléfono, formulario con consentimiento obligatorio y campos ordenados; 7 pruebas y envío real en Android verificados.
- [ ] Borrar las 3 solicitudes de prueba (qa-fase2@operixdispatch.com): espera autorización expresa de Susana.
- [ ] Avisos por correo de nuevas solicitudes: no existen; espera autorización para implementarlos.
- [ ] Reemplazar ilustraciones por capturas reales de Operix: espera capturas de Susana.
- [ ] Publicar la portada: espera autorización expresa de Susana.

- [x] Publicar la política estática independiente con las 12 secciones intactas: /privacidad, /privacidad/ y /privacidad/index.html responden HTTP 200 con texto íntegro en HTML; lectura sin JavaScript verificada en producción, sin cambios de DNS ni otros módulos. La aceptación de Google Play Console requiere una nueva revisión de Google.

- [x] Corregir los accesos genéricos de activación de voluntarios para no elegir una organización fija; código explícito o enlace de compañía, 4 pruebas y navegación en computadora/teléfono verificadas, sin cambios de datos ni permisos ni envío de correos reales.

- [x] Corregir avisos confirmados: ruta personal de Guardias, recuperación del feed tras fallo temporal y acceso autorizado desde navegadores de teléfono; 40 pruebas específicas aprobadas y compilación automática correcta, sin escrituras ni publicación.
- [ ] Comprobar estos recorridos con la sesión real de Susana: no se pudo obtener su sesión propia; no confirmar asignaciones reales sin autorización.

- [x] Guardias, cierre acotado: complemento atómico turno/cupos y matriz concreta de cuatro sesiones preparados; 13 comprobaciones PostgreSQL locales y 2 pruebas de contrato nuevas aprobadas; sin SQL aplicado al destino ni escrituras habilitadas.
- [x] Guardias, contratos v3 preparados sin transporte ni cambios de diseño/destino; pruebas de integración segura nuevas ejecutadas.
- [ ] Guardias, conectar consultas y operaciones reales: único bloqueo de habilitación es instalación autorizada 01→02→03→complemento atómico 05 y validación de permisos con sesiones reales en entorno aislado; no encadenar creación de turno/cupos.
- [x] Guardias, fase 0: esquema y permisos reales auditados, diferencias contrastadas, diseño y pruebas preparados; 42 pruebas existentes aprobadas, sin cambios de producción.
- [x] Guardias, revisión previa de fase 1: SQL completo y explicación de políticas/GRANT, funciones, índices, restricciones y riesgos entregados; creación y pruebas de seguridad en PostgreSQL desechable aprobadas, no equivalen a verificación real. Sin cambios en producción.
- [x] Guardias, revisión adicional: contrato y privilegios reales revisados, cuatro carreras locales verificadas, SQL v2 e informe preparados; autodelegación prohibida por decisión de Susana, sin cambios de destino.
- [x] Guardias, cierre de candidata: G-04/G-07 y reemplazo propuestos; 44 comprobaciones locales aprobadas y v3 entregada, sin aplicar; sesiones reales pendientes.
- [x] Guardias, interfaz Recursos y consulta personal implementada sin operaciones SQL ni datos ficticios; 19 pruebas aprobadas y compilación correcta.
- [ ] Guardias, verificación visual autenticada: falta sesión de la solicitante en la vista previa; no fue posible obtener su sesión propia.
- [ ] Guardias, fases 1–5: implementar por fases después de autorización explícita; bloqueado hasta aprobación.

- [x] Evitar fallos silenciosos de TV: solicitud con límite de tiempo, validación, aviso y reintento; recuperación a PIN real comprobada y 4 pruebas aprobadas.
- [ ] Verificar ventanas locales y TV vinculada con la cuenta de Susana: falta iniciar sesión en la vista previa; no fue posible obtener su sesión de prueba.

- [x] Compartir lectura de grifos entre organizaciones sin ampliar permisos de modificación; políticas verificadas, 3 pruebas aprobadas y consulta autenticada de 36 registros de otra organización comprobada en el mapa.

- [x] Sustituir rutas móviles antiguas por Voluntarios y conservar push; 15 pruebas de rutas aprobadas, compilación automática correcta y acceso sin sesión verificado.
- [ ] Verificar navegación de Voluntarios con sesión real en dispositivo nativo: requiere iniciar sesión en la vista previa y disponer del dispositivo.

- [x] Mostrar la confirmación de cierre por encima del personal y oscurecer el fondo.
- [x] Incluir nombre e ID de la emergencia en la ficha PDF descargable.
- [x] Equilibrar el tema blanco de Consola de Despacho: menú lateral, bordes y controles en la misma paleta.
- [x] Separar Consola, Emergencias Activas y Comunicados / Notas en vistas independientes de Operaciones, reutilizando sus componentes actuales.
- [x] Convertir Pantalla Central en un dashboard de TV sin ningún elemento visual de Emergencias Activas ni scroll de página.
- [x] Validar navegación, orden del menú, acciones operativas, consola del navegador, compilación y ajuste completo según viewport.
- [ ] Reorganizar Acciones en pestañas sin ocultar información crítica.
- [ ] Integrar controles de ubicación y mapa en dos columnas de escritorio y una en móvil.
- [ ] Validar el recorrido operativo completo indicado por la usuaria.
- [x] Mejorar el módulo de Grifos con estados visuales, ficha rápida, ficha completa y filtros.
- [x] Ampliar los datos propios de grifos con campos operacionales opcionales, sin inventar datos históricos.
- [x] Permitir múltiples bocas por grifo, cada una con su diámetro individual y presentación visual clara.
- [x] Validar visualmente el mapa de grifos y confirmar que despacho, emergencias y rutas siguen intactos.
- [x] Incorporar estados y ficha rápida de grifos en la segunda pantalla “Mapa” de Pantalla Central.
- [ ] Ampliar y reorganizar la ventana del Mapa Operativo para evitar controles angostos.
- [x] Aislar el reloj de la Consola de Despacho para evitar re-renders por segundo.
- [x] Usar Realtime para emergencias, móviles y voluntarios con polling solo de reconciliación.
- [x] Carga diferida de módulos pesados (mapas, pantalla central, dashboard, auditoría, exportaciones).
- [x] Memoizar tarjetas y paneles de la consola para reducir re-renders.
- [x] Permitir corregir manualmente una ubicación compartida y bloquear sobrescrituras automáticas.
- [x] Panel de Personal en la consola para cambiar estado y disponibilidad con auditoría.
- [x] Validar móviles pendientes (KM obligatorio) antes de finalizar una emergencia.
- [x] Corrector ortográfico nativo (es-CL) en los campos de texto del despacho.
- [x] Zoom con la rueda del mouse sobre el mapa de la ventana de despacho.
- [x] Claves de estado por móvil (6-3, 6-7, 6-9, 6-10) controladas individualmente en la consola.
- [x] Mantener en app móvil y voluntarios solo despachada / en trabajo / controlada / finalizada.
- [x] Landing: CTA demo/llamada, "Operix en operaciones reales", tarjeta radio VHF/UHF, FAQ offline/radio/demo, Plan Global Institucional, footer Comercial Hels SpA.
- [x] Pantalla Central: selector de vistas y pantallas remotas por código sin inicio de sesión (/tv).
- [x] Acceso multirrol a Operix Voluntario (admin/operador/oficial/voluntario/visor)
- [x] SEC-20 tercera corrección: registro de organizaciones sin inicio de sesión implícito y con respuesta idéntica para cuentas nuevas/existentes; invitaciones sin «Ya tienes una cuenta». Aceptación automática tras crear cuenta NO implementada (servidor sin bloqueo de fila ni idempotencia); pendiente de autorización de la usuaria y de publicación.
