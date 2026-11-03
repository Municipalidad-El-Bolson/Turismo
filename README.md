# Turismo

Aplicacion web para que establecimientos carguen ocupacion semanal y para que usuarios de Turismo administren cumplimiento y estadisticas.

## Stack

- Frontend: Next.js + React + TypeScript
- Backend: Python + FastAPI
- Base de datos: MongoDB

## Estructura

```text
frontend/   App Next.js
backend/    API FastAPI
docker-compose.yml
```

## Levantar con Docker

```bash
docker compose up --build
```

Frontend: http://localhost:3000  
Backend: http://localhost:8000/docs

## Levantar en desarrollo local

1. Copiar variables de entorno:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.local.example frontend/.env.local
```

2. Levantar MongoDB:

```bash
docker compose up -d mongodb
```

3. Instalar y correr backend:

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

4. Instalar y correr frontend:

```bash
cd frontend
npm install
npm run dev
```

Frontend: http://localhost:3000  
Backend: http://localhost:8000/docs

## Accesos

- Emprendedores: ID numérico existente, sin contraseña, por decisión de la responsable. Conocer el ID permite operar ese establecimiento; no compartirlo públicamente.
- Agencia: usuario y contraseña para administración, turismo y marketing. Las credenciales no se muestran en el login ni se incluyen en el repositorio.
- La API emite sesiones opacas con vencimiento de 8 horas y valida identidad/rol. El frontend mantiene el token en memoria; recargar exige ingresar nuevamente.
- No hay fallback demo ni importaciones automáticas al arrancar. No ejecutar seeders ni recrear volúmenes en producción.
- Para renovar una credencial de agencia existente: backend/provision_credentials.py exige ID, rol y un archivo de salida privado fuera del repositorio; revoca sesiones previas. No usarlo para los emprendedores que ingresan por ID.
- Se recomienda HTTPS; el despliegue actual solicitado usa HTTP.

## Cumplimiento diario

Días respondidos únicos / días activos, desde el 1 de noviembre de 2026 hasta hoy (Argentina/Salta), descontando bajas comerciales y temporales, incluidos intervalos históricos superpuestos sin duplicar días. Ocupación cero cuenta como respuesta. Sin alta explícita se presume alta anterior al programa. Los administradores pueden cargar fechas e historial; los emprendedores solicitan correcciones desde Notificar error.

## Pruebas

Unitarias: PYTHONPATH=backend python3 -m unittest discover -s backend/tests -p 'test_*.py'.
Integración: backend/tests/integration_check.py requiere una base MongoDB vacía y desechable llamada turismo_integration_check, nunca producción.
Ver evidencia y limitaciones en VALIDACION-2026-11-02.md.

## WhatsApp

La app mantiene el launcher asistido de WhatsApp Web/app y suma envio real masivo mediante WhatsApp Cloud API de Meta.

Para enviar mensajes reales, configurar en el servidor:

```env
WHATSAPP_ACCESS_TOKEN=token_de_meta
WHATSAPP_PHONE_NUMBER_ID=id_del_numero_de_whatsapp
WHATSAPP_WABA_ID=id_de_la_waba
WHATSAPP_VERIFY_TOKEN=token_de_verificacion_elegido_por_el_equipo
WHATSAPP_TEMPLATE_NAME=recordatorio_carga
WHATSAPP_ALLOWED_TEMPLATE_NAMES=recordatorio_carga,carga_incompleta,aviso_administrativo
WHATSAPP_TEMPLATE_LANGUAGE=es_AR
WHATSAPP_API_VERSION=v20.0
WHATSAPP_UTILITY_MESSAGE_COST_ARS=37.68
META_APP_SECRET=app_secret_de_meta
```

La plantilla aprobada en Meta debe aceptar tres variables en el cuerpo:

```text
{{1}} nombre del establecimiento
{{2}} fecha de inicio del periodo
{{3}} detalle adicional
```

Desde Cumplimiento, el boton `Recordar pendientes` abre el modal de comunicacion. En modo masivo, `Enviar masivo por API` envia todos los pendientes con telefono usando una plantilla aprobada.

Controles de seguridad:

- Solo el usuario admin puede ejecutar `/admin/whatsapp/bulk`.
- El frontend pide confirmacion antes de enviar y muestra el costo estimado.
- El backend rechaza envios no confirmados.
- El backend rechaza plantillas que no esten en `WHATSAPP_ALLOWED_TEMPLATE_NAMES`.
- Cada intento queda auditado en MongoDB en la coleccion `whatsapp_send_audits`.
- El envio por API tiene un limite de 400 destinatarios por tanda.

Si las credenciales no estan configuradas, el sistema avisa y se puede seguir usando el envio asistido por WhatsApp Web/app.

### Webhook de WhatsApp Cloud API

El backend expone:

```text
GET  /webhooks/whatsapp
POST /webhooks/whatsapp
```

URL local:

```text
http://localhost:8000/webhooks/whatsapp
```

URL para Meta en produccion, si el backend esta publicado directo por el puerto 8000:

```text
https://TU-DOMINIO-O-TUNEL/webhooks/whatsapp
```

El `Verify Token` que se carga en Meta Developers debe ser exactamente el valor de `WHATSAPP_VERIFY_TOKEN`.

El POST valida `X-Hub-Signature-256` con `META_APP_SECRET`, procesa solo eventos con `object=whatsapp_business_account` y `changes[].field=messages`, guarda mensajes entrantes en `whatsapp_inbound_messages` y evita duplicados usando el `message_id`.

Para probar localmente el GET:

```bash
curl "http://localhost:8000/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=TU_VERIFY_TOKEN&hub.challenge=12345"
```

Para exponer temporalmente el webhook por HTTPS se puede usar un tunel como ngrok o Cloudflare Tunnel apuntando al backend:

```bash
ngrok http 8000
```

En Meta Developers cargar:

```text
Callback URL: https://TU-TUNEL/webhooks/whatsapp
Verify token: el valor de WHATSAPP_VERIFY_TOKEN
```

Para probar envio saliente de texto desde el contenedor:

```bash
docker compose exec backend python -c "import asyncio; from app.whatsapp import send_text_message; asyncio.run(send_text_message('549XXXXXXXXXX', 'Mensaje de prueba desde Turismo'))"
```

## Proximos pasos sugeridos

- Agregar autenticacion real con contrasenas/JWT.
- Integrar proveedor de WhatsApp, por ejemplo Twilio o Meta WhatsApp Cloud API.
- Agregar jobs programados para recordatorios semanales.
- Definir unidades por establecimiento si se necesita cargar detalle por unidad.
