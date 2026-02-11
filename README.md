# Sistema de Gestión de Devoluciones de Recibos

Backend completamente funcional en Node.js + Express + SQLite

## Instalación Rápida

```bash
# 1. Instalar dependencias
npm install

# 2. Iniciar servidor
npm start

# Servidor escuchando en http://localhost:5432
```

## Credenciales por Defecto

- **Usuario**: admin
- **Contraseña**: admin123

## API Endpoints

### Autenticación

```bash
# Login
curl -X POST http://localhost:5432/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123"}'

# Respuesta
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {"id":1,"username":"admin","role":"admin"}
}
```

### Devoluciones

```bash
# Listar devoluciones (requiere token)
curl -H "Authorization: Bearer TOKEN" \
  http://localhost:5432/api/devoluciones

# Estadísticas
curl -H "Authorization: Bearer TOKEN" \
  http://localhost:5432/api/devoluciones/estadisticas

# Actualizar estado
curl -X PATCH http://localhost:5432/api/devoluciones/1 \
  -H "Authorization: Bearer TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"estado":"pagada"}'
```

### Importación de Archivos

```bash
# Vista previa del archivo
curl -X POST http://localhost:5432/api/importacion/preview \
  -H "Authorization: Bearer TOKEN" \
  -F "file=@archivo.xlsx"

# Ejecutar importación
curl -X POST http://localhost:5432/api/importacion/ejecutar \
  -H "Authorization: Bearer TOKEN" \
  -F "file=@archivo.xlsx"
```

## Estructura de Datos

### Tabla: devoluciones
- `id`: ID único
- `referencia`: Referencia del banco (única)
- `nombre_deudor`: Nombre del cliente
- `iban`: IBAN del cliente
- `importe`: Monto de la devolución
- `motivo`: Motivo de la devolución
- `estado`: pendiente, pagada, expirada
- `fecha_carga`: Fecha de importación
- `fecha_pago`: Fecha del pago

### Tabla: pagos
- `id`: ID único
- `devolucion_id`: Referencia a devolución
- `monto`: Monto del pago
- `estado`: pendiente, completado, fallido
- `stripe_payment_id`: ID de Stripe (cuando se implemente)
- `enlace_pago`: URL única de pago

### Tabla: mensajes_whatsapp
- `id`: ID único
- `devolucion_id`: Referencia a devolución
- `numero_telefono`: Número de WhatsApp
- `mensaje`: Contenido del mensaje
- `estado`: pendiente, enviado, fallido
- `fecha_envio`: Fecha de envío

## Formato de Archivo Excel para Importación

El archivo debe tener las siguientes columnas (exactamente como se muestran):

| Referencia | Nombre Deudor | IBAN | Importe | Motivo |
|---|---|---|---|---|
| REF001 | Juan García | ES9121000418450200051332 | 1.234,56 | Fondos insuficientes |
| REF002 | María López | ES9121000418450200051333 | 2.345,67 | Cuenta cerrada |

**Notas importantes:**
- La columna "Referencia" debe ser única
- El "Importe" puede usar coma (1.234,56) o punto (1234.56)
- Las columnas "IBAN" y "Motivo" son opcionales
- Las primeras filas se saltan si son encabezados

## Próximas Fases

- [ ] Integración con CRM para obtener teléfonos
- [ ] Sistema de WhatsApp
- [ ] Integración con Stripe
- [ ] Frontend administrativo
- [ ] Dashboard con gráficos
- [ ] Página web estática

## Notas de Desarrollo

- Base de datos SQLite local (devolucion_recibos.db)
- Sin dependencias externas complejas
- Código JavaScript puro (sin TypeScript)
- Listo para desplegar en cualquier servidor Node.js
