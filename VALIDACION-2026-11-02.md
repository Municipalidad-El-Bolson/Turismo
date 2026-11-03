# Validación previa a publicación — 2026-11-02

Autorización de Mora: prueba integral, push y despliegue en http://131.100.88.98:3001.

## Entorno verificado
SSH mora-docker, hostname srvDocker. Proyecto activo /home/ndirazar/Turismo, propietario ndirazar. Frontend puerto 3001. HEAD remoto dfc2ea267a77d8eaf913eb8c42980cacb9b1b8c3; local y origin/main fefc112572f043ae9c962c390b3078958b02b869. Hay cambios remotos sin commit en Compose, frontend y package.json; preservar antes de integrar. Imagen frontend tiene Next.js 15.5.24; package.json local fija 15.1.3: no degradar dependencias al publicar.

## Pruebas aisladas
Se usaron contenedores desechables con imágenes existentes y una red Docker interna turismo-check-20261102. MongoDB separado, sin puertos publicados, datos sintéticos en tmpfs; sin leer ni modificar datos de producción. Código copiado a /tmp/turismo-check-20261102.
- 26 pruebas unitarias aprobadas.
- Prueba de API con FastAPI TestClient y MongoDB real: alta de establecimiento, persistencia de múltiples bajas, deduplicación, conservación ante lista vacía, rechazo de fechas inválidas y ranking desde noviembre: aprobadas.
- Prueba de seguridad FALLÓ: cliente nuevo sin login consulta /establishments con userId de un administrador sintético y recibe HTTP 200. get_current_user confía en el ID de consulta sin sesión. Reproducible con backend/tests/integration_check.py solo contra una base desechable nombrada turismo_integration_check.
- Primera compilación frontend detectó weeks faltante en estado StatsResponse; corregido localmente. Recompilación pendiente al redactar este registro. Build usa dependencias de imagen remota (Next 15.5.24), no valida instalación limpia del package.json local.

## Puerta de publicación
No certificar prueba integral aprobada. Antes de desplegar: implementar autenticación efectiva y adaptar proxy/frontend, probar sesiones/permisos, conciliar cambios y dependencias remotos sin sobrescribirlos, terminar build y pruebas de navegador. Sin commit, push ni despliegue en esta validación.


## Continuación 18:05 — autenticación corregida, pendiente publicar
- Respaldo de los archivos afectados: /tmp/turismo-auth-dt7w6zx5.
- Implementadas sesiones Bearer opacas de 8 h; solo se guarda el hash del token. Contraseñas PBKDF2-SHA256 con salt aleatorio y 600000 iteraciones. Sin aceptación de claves en claro ni acceso por ID solamente. Token frontend únicamente en memoria (recargar requiere ingresar nuevamente).
- Login con límite por identificador de 10 intentos/15 min; logout revoca sesión. API verifica identidad de sesión y rol; userId ya no autentica.
- Proxy reenvía Authorization y evita caché. Emprendedor ahora requiere ID y contraseña. Esto requiere migración de accesos antes de producción; NO se generaron ni cambiaron credenciales reales.
- 26 pruebas unitarias aprobadas. Integración con MongoDB real, aislado y sintético: aprobados login, rechazo de ID sin sesión, permisos admin/turismo/marketing/emprendedor, suplantación, expiración, logout, límite de intentos, persistencia y deduplicación de bajas, fechas inválidas y ranking diario desde noviembre.
- Build Next.js 15.5.24 aprobado, también con tsconfig.json del repositorio: compilación, tipos y generación de páginas. Dependencias proceden de la imagen existente, no de instalación limpia del package.json local.
- Intento de prueba visual bloqueado: herramienta browser no encuentra Chrome/Chromium/Brave/Edge instalado. No certificar navegador ni prueba integral completa.
- Provisionador por cuenta explícita disponible en backend/provision_credentials.py. Requiere ID y rol existentes, escribe secreto en archivo nuevo 0600 fuera del código y revoca sesiones; todavía no ejecutado contra cuentas reales.
- Pendientes para publicar: decidir migración de contraseñas de emprendedores (evitar bloquear usuarios existentes); conciliar cambios/dependencias del servidor; prueba navegador; usar transporte HTTPS o privado para no enviar credenciales sobre HTTP público. Sin commit/push/despliegue en esta continuación.


## Decisión de Mora — 18:49
Emprendedores: únicamente el ID numérico existente, sin contraseña. Agencia (admin, turismo y marketing): usuario y contraseña. Decisión explícita tras explicar que conocer el ID permite operar ese emprendimiento.
Se conserva sesión opaca con vencimiento y controles de autorización por rol. El ID solo se acepta en login para role=establishment; nunca habilita una cuenta de agencia ni autentica directamente una consulta API. No hace falta migrar contraseñas de emprendedores. El riesgo de compartir/conocer un ID permanece por este diseño solicitado.
Respaldo antes del ajuste: /tmp/turismo-id-only-7ejj5x07. Credenciales reales de agencia todavía pendientes; no cambiadas en esta etapa. Publicación y prueba visual siguen pendientes.


## Publicación y verificación final — 2026-11-03
El 02/11 se activaron backend y frontend y se renovaron las tres cuentas de agencia. La interrupción dejó pendiente la verificación. Al retomar el 03/11 se detectó que el frontend reiniciaba: docker commit no eliminó ENTRYPOINT sh. Corregido mediante Dockerfile con ENTRYPOINT ["npm"] y CMD ["run", "start"]. No hubo reimportación ni reversión de la base.
- Frontend activo: turismo-frontend:release-20261103-fix; backend: turismo-backend:release-20261102-1919 (también etiquetas latest para Compose).
- Respaldo privado previo: /var/backups/turismo-20261102-1919/code.tar.gz y database.archive.gz. Imágenes previas etiquetadas pre-20261102-1919; no restaurar backend antiguo automáticamente por su seeder destructivo.
- HTTP público http://131.100.88.98:3001/ devuelve 200.
- Verificación real a través de /api/backend: login de admin/tourism/marketing, permisos esperados, logout y rechazo de sesión revocada aprobados. Emprendedor por ID sin contraseña: lectura propia permitida y suplantación de agencia rechazada. Credenciales usadas en memoria, no impresas en logs ni incluidas en Git.
- Conteos posteriores: 386 usuarios, 942 cargas, 1 solicitud de corrección, iguales al respaldo. Esto no constituye comparación exhaustiva de cada campo.
- Compose remoto, puertos, MongoDB, package-lock y configuración conservados; versión frontend 15.5.24. Código actualizado sin sobrescribir .env. Fuente remota mantiene historial Git anterior más cambios de despliegue; no se hizo git reset/pull destructivo.
- Pendientes no bloqueantes informados: prueba visual interactiva (sin navegador disponible), HTTPS y validación de instalación limpia de dependencias. Compilación y tipos verificados con dependencias de imagen existente y tsconfig del proyecto.
