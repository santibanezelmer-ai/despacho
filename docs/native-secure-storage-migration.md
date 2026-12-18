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
5. Si existen ambas copias gana la de vencimiento más reciente (cubre el caso
   de volver a una versión anterior de la app y actualizar otra vez).

## Pasos para activarla (requieren autorización y una nueva compilación nativa)

1. Elegir y verificar un plugin de Capacitor 8 respaldado por Keychain (iOS) y
   Keystore (Android). **Pendiente**: no se ha elegido ni verificado ninguno.
   Revisar: compatibilidad con Capacitor 8, accesibilidad del ítem de Keychain
   (debe poder leerse con el dispositivo bloqueado después del primer
   desbloqueo, o las notificaciones que despiertan la app no podrán restaurar
   la sesión), exclusión de respaldos y comportamiento al reinstalar.
2. Instalar el plugin, `npx cap sync` y recompilar iOS y Android. Una versión
   web publicada **no** basta: el plugin es código nativo.
3. Crear dos adaptadores `KeyValueStore`: uno sobre `Preferences` (legado) y
   otro sobre el plugin (seguro).
4. En `nativeAuthStorage.ts`, y solo ahí (es el único espejo de sesión):
   - ejecutar la migración dentro de la cadena de escritura existente
     (`writeChain`) antes de la primera lectura de `doRestore`;
   - leer del almacén seguro y, si está vacío, del antiguo;
   - escribir en el almacén seguro; si la escritura falla, escribir en el antiguo;
   - en `clearNativeAuthSession`, borrar en ambos.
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
