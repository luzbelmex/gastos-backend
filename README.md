# gastos-backend

Backend para una plataforma personal de control de gastos mensuales.

## Tecnologías

- Node.js
- TypeScript
- Express
- MongoDB
- Mongoose
- bcrypt
- CORS
- x-api-key (cabecera de autenticación)
- Prettier

## Requisitos

- Node.js 26.x (la versión verificada está en `.nvmrc`)
- npm incluido con Node.js
- MongoDB local o una instancia remota

## Instalación

```bash
nvm install
nvm use
npm ci
cp .env.example .env
```

## Variables de entorno

```env
PORT=3000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/gastos
API_KEY=change_me
CORS_ORIGIN=http://localhost:5173
```

## Scripts

```bash
npm run dev
npm run build
npm run start
npm run format
npm run check
```

## Endpoints iniciales

- `GET /` - respuesta base de la API
- `GET /health` - estado del backend

La API exige la cabecera `x-api-key` en cada request para las rutas protegidas.

## Desarrollo

- El proyecto utiliza TypeScript con compilación a `dist`.
- La conexión con MongoDB se inicializa al iniciar el servidor.
- El código está preparado para que se agregue la lógica de usuarios y gastos en etapas posteriores.
