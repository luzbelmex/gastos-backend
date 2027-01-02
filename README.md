# gastos-backend

API Express/TypeScript/Mongoose para registros de gastos por usuario.

El código de este repositorio se distribuye bajo la [licencia MIT](LICENSE).

## Requisitos e instalación

Usa **Node.js 26.x**, el npm incluido con Node.js y una instancia de MongoDB.
Con `nvm`, instala y activa la versión verificada de `.nvmrc`:

```bash
nvm install
nvm use
npm ci
```

Configura `.env` a partir de `.env.example` (`MONGODB_URI`, `API_KEY`, `JWT_SECRET`, `CORS_ORIGIN`) y ejecuta `npm run dev`.

## Scripts

- `npm run dev`, `npm run build`, `npm run start`, `npm run check`, `npm run format`

La captura normal se realiza desde el frontend: crea meses vacíos, agrega movimientos y registra pagos o tarjetas. El script histórico de migración de libros se conserva únicamente para compatibilidad y no es parte del flujo recomendado.

## API

`/api/auth/*` no requiere API key: `POST /register`, `POST /login`, `GET /me` (Bearer JWT). Todo lo siguiente requiere `x-api-key` y Bearer JWT:

- `GET /api/months` lista los meses del usuario.
- `POST /api/months` crea un mes vacío con `{ year, month }`.
- `GET /api/months/:year/:month` obtiene un mes (`month` es un slug español en minúsculas) e incluye un resumen de nómina calculado en tiempo de consulta. Devuelve los movimientos en orden ascendente de fecha (las fechas antiguas no válidas quedan al final); `pagado` es `false` para movimientos sin ese dato.
- `PUT /api/months/:year/:month` crea/edita `{ title, entries, sections }` del usuario autenticado sin alterar sus pagos.
  Cada movimiento admite `pagado` como booleano; si se omite al enviar un movimiento, se trata como `false`.
- `POST /api/months/:year/:month/paychecks` crea `{ amount, payday }`; `PUT` y `DELETE` en `/paychecks/:paycheckId` editan/eliminan exclusivamente un pago propio. Las respuestas devuelven el mes con resúmenes renovados.
- `GET /api/months/supporting` devuelve útiles, pagos anuales, tarjetas, planes y template del usuario.
- `POST /api/months/supporting/:section` agrega una fila a `paymentPlans`, `annualPayments` o `cardControl`; recibe `{ concept, amount?, date?, details? }`.
- `GET /api/health` verifica el servicio.

La captura normal es manual y usa fechas ISO `AAAA-MM-DD`. Cada mes puede tener múltiples pagos de nómina; cada pago tiene ID persistido, importe no negativo y fecha del propio mes. El ciclo cubre desde el día de pago hasta el día anterior a la siguiente nómina registrada; a falta de esta, se estiman 14 días contando el día de pago. Los movimientos se asignan por su fecha, incluso si cruzan de mes. `totalDue` suma solo los movimientos pendientes y `remaining` resta del sueldo todos los gastos del ciclo, pagados o no. Los totales de `sections` son metadatos manuales. Los campos heredados `salary`/`payday` se preservan y, si el arreglo `paychecks` está vacío, se exponen como un pago derivado válido durante la transición.
