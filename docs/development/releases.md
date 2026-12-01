# Releases al cliente (sin Google Play)

## Una sola vez
1. Cuenta en expo.dev, `eas login`, y crear `EXPO_TOKEN` (Account settings > Access tokens).
2. Guardarlo en GitHub > Settings > Secrets and variables > Actions > `EXPO_TOKEN`.
3. `npx expo install expo-updates` (si aún no está) y subir el cambio.
4. `eas build -p android --profile preview` -> enviar el enlace del APK al cliente.
   El cliente debe permitir "instalar apps desconocidas" esa vez.

## Cada release
1. Subir la versión en `app.json`, `package.json` y `constants/appInfo.ts` (+ `LAST_UPDATE`).
2. Commit a main y `git tag v1.1.3 && git push --tags`.
3. GitHub Actions corre tipos y tests y publica la actualización OTA.
   El cliente la descarga al abrir la app y la aplica al abrirla de nuevo.

## Cambios nativos (nueva dependencia nativa o SDK)
Usar el tag `v1.2.0-native`: además de la OTA genera un APK nuevo que el cliente debe reinstalar.
`runtimeVersion` en `app.json` es un valor fijo (hoy `"1.1.2"`): NO sigue a `version`. Solo se cambia cuando hay cambios nativos, junto con un APK nuevo; así los APK viejos no reciben OTAs incompatibles y los demás reciben todas.

## Rollback
`eas update:republish` de la actualización anterior.
