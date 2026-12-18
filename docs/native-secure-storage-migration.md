# Migración de la sesión nativa a Keychain / Android Keystore (SEC-13)

Estado: **PREPARADA, NO ACTIVADA.** Ningún archivo de la app importa todavía
`src/services/secureSessionMigration.ts`. La sesión nativa sigue guardándose
como hoy, mediante `src/services/nativeAuthStorage.ts`.

## Situación actual

- Clave: `operix.native.auth.session` (objeto de sesión: access token + refresh token).
- Almacén: `@capacitor/preferences` → `UserDefaults` en iOS y `SharedPreferences`
  en Android. No está cifrado por la app.
- No hay ningún plugin de almacenamiento seguro en `package.json`.
- Las contraseñas ya no se guardan en ningún almacén (ver `src/lib/loginCredentials.ts`).

## Qué queda preparado en el repositorio

- `src/services/secureSessionMigration.ts`: rutina `migrateSessionToSecureStore(legacy, secure, key)`
  independiente del plugin (el almacén seguro se inyecta).
- `src/test/secureSessionMigration.test.ts`: reglas probadas con almacenes en memoria.

Reglas de la rutina:

1. La copia antigua se borra **solo** después de escribir la copia segura y
   leerla de vuelta idéntica.
2. Si el almacén seguro no está disponible, falla o devuelve otro valor, la
   copia antigua queda intacta (`kept-legacy`) y la app sigue como hoy.
3. No contacta al servidor de autenticación ni rota el refresh token: no puede
   cerrar sesiones ni provocar reutilización de tokens.
4. Es idempotente: puede ejecutarse en cada arranque.
5. Si existen ambas copias y son distintas, gana la de vencimiento más
   reciente (cubre el caso de volver a una versión anterior de la app y
   actualizar otra vez). El vencimiento se toma de `expires_at` y, si falta,
   del propio token de acceso (dato `exp`, leído localmente).
6. Casos límite:
   - copias idénticas: se elimina solo el duplicado antiguo;
   - una copia con vencimiento legible y otra sin él: prevalece la que lo tiene;
   - mismo vencimiento: se conserva la copia segura;
   - **dos copias distintas y ninguna con vencimiento legible:** resultado
     `undetermined`. No se borra ni se sobrescribe nada, porque los tokens de
     renovación rotan y elegir mal descartaría la única sesión válida. Se sigue
     leyendo primero la copia segura y la antigua queda como respaldo hasta el
     próximo inicio o cierre de sesión;
   - valores de vencimiento inválidos (0, negativos, texto no numérico) cuentan
     como «sin vencimiento»;
   - si la copia segura recién escrita no coincide al releerla, se retira para
     que nunca se lea un valor no verificado; la antigua queda intacta.

## Pasos para activarla (requieren autorización y una nueva compilación nativa)

1. Complemento propuesto: **`@aparajita/capacitor-secure-storage` 8.0.1**
   (licencia MIT). **No está instalado.** Datos tomados de su página de npm y
   de su repositorio el 18-12-2026, sin compilarlo ni probarlo en este proyecto:
   - declara soporte para Capacitor 8 (`@capacitor/core ^8.0.2`); el proyecto
     usa `@capacitor/core ^8.3.0`, `@capacitor/android ^8.4.3` y ya tiene
     `@capacitor/app ^8.1.0`. También pide `@capacitor/ios ^8.0.2` y
     `@capacitor/keyboard ^8.0.0`, que hoy no están en `package.json`;
   - iOS: guarda en el llavero del sistema (Keychain), propio de la app;
   - Android: su descripción indica almacenamiento respaldado por Android
     Keystore. **Por verificar en el código nativo antes de instalar**: desde
     qué versión de Android y qué ocurre si la clave del Keystore se invalida;
   - API de claves y valores (`get`/`set`/`remove`, `getItem`/`setItem`/
     `removeItem`) que se adapta directamente a la interfaz `KeyValueStore`.

   Configuración obligatoria al activarlo:
   - **Acceso al llavero:** usar `KeychainAccess.afterFirstUnlockThisDeviceOnly`.
     El valor por defecto del complemento es `whenUnlocked`, que impediría
     restaurar la sesión cuando una notificación despierta la app con el
     teléfono bloqueado. «ThisDeviceOnly» evita que la sesión viaje en respaldos
     a otro equipo.
   - **Sincronización con iCloud:** desactivada (la sesión no debe salir del
     dispositivo).
   - **Reinstalación en iOS:** el llavero **no** se borra al desinstalar la
     app. En el primer arranque tras instalar (marca guardada en `Preferences`,
     que sí se borra) hay que eliminar la copia segura para no revivir una
     sesión antigua.
   - **Prefijo de claves:** fijarlo explícitamente y no cambiarlo después.

   Alternativa evaluada: `capacitor-secure-storage-plugin`. Su versión actual
   (0.15.0) exige Capacitor 9; para Capacitor 8 habría que fijar la 0.14.2. Se
   descarta como primera opción por depender de una versión ya superada y
   porque su documentación no expone la opción de acceso al llavero.

   Nota del proyecto: `@capacitor/cli` está en una versión de desarrollo 9.x
   mientras el resto es 8.x; conviene alinearlo antes de sincronizar un
   complemento nativo nuevo.
2. Instalar el plugin, `npx cap sync` y recompilar iOS y Android. Una versión
   web publicada **no** basta: el plugin es código nativo.
3. Crear dos adaptadores `KeyValueStore`: uno sobre `Preferences` (legado) y
   otro sobre el plugin (seguro).
4. En `nativeAuthStorage.ts`, y solo ahí (es el único espejo de sesión):
   - ejecutar la migración dentro de la cadena de escritura existente
     (`writeChain`) antes de la primera lectura de `doRestore`;
   - leer del almacén seguro y, si está vacío, del antiguo;
   - escribir en el almacén seguro; si la escritura falla, escribir en el antiguo;
   - en `clearNativeAuthSession`, borrar en ambos;
   - ante el resultado `undetermined`, no intentar la copia antigua mientras la
     segura funcione: usar un token de renovación ya rotado puede hacer que el
     servidor revoque toda la sesión.
5. Mantener la lectura de respaldo del almacén antiguo durante al menos dos
   versiones publicadas antes de retirarla.

## Compatibilidad

- Un usuario con sesión abierta conserva su sesión: la primera apertura tras
  actualizar copia la sesión, la verifica y recién entonces borra la antigua.
- Si el plugin falla en un dispositivo concreto, ese dispositivo sigue
  funcionando con el almacén actual.
- Web y PWA no cambian: no usan este espejo.

## Vuelta atrás

Publicar una compilación que lea primero del almacén antiguo. Mientras dure el
período de doble lectura (paso 5) no se pierde ninguna sesión. Pasado ese
período, volver atrás obliga a iniciar sesión otra vez.

## Pruebas pendientes en dispositivos reales

- Actualizar con sesión abierta en iOS y Android: sigue dentro sin pedir clave.
- Arranque sin red tras migrar.
- Notificación con la app cerrada y el teléfono bloqueado: la sesión se restaura.
- Cerrar sesión: no queda sesión en ninguno de los dos almacenes.
- Reinstalar la app en iOS: comprobar si el ítem de Keychain sobrevive y decidir
  si debe descartarse en el primer arranque.
