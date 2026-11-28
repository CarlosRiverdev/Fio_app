# Fío App — Guía de Desarrollo y Operación

Monorepo de la aplicación de gestión de créditos de mostrador (**Fío**), compuesto por:
- `apps/api`: Backend en NestJS + Prisma 7 + PostgreSQL.
- `apps/mobile-web`: App móvil/web en React + Vite + Tailwind v4 + shadcn/ui + Capacitor 6.
- `packages/shared`: Esquemas Zod y tipos compartidos (`@fio/shared`).

---

## 1. Requisitos previos
- **Node.js 22 LTS** y **pnpm** (`corepack enable`).
- **Docker** (para PostgreSQL local en el puerto `5433`).
- **JDK 17+** y **Android SDK** *(solo si deseas compilar el APK localmente; para probar en navegador no hace falta)*.

---

## 2. Configuración inicial (primera vez)

1. **Instalar dependencias:**
   ```bash
   pnpm install
   ```

2. **Compilar el paquete compartido:**
   ```bash
   pnpm --filter @fio/shared build
   ```

3. **Configurar variables de entorno:**
   - Copia `apps/api/.env.example` a `apps/api/.env` y completa:
     - `DATABASE_URL` (apuntando al puerto `5433` del Docker local).
     - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` y `ENCRYPTION_KEY`.
     - `FRONTEND_URL=http://localhost:5173`
     - `AUTH_DEV_LOGIN_ENABLED=true` *(solo para desarrollo local)*.
     - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_AUTH_REDIRECT_URI` *(para probar OAuth real)*.
     - `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` *(para el asistente de voz)*.
   - Copia `apps/mobile-web/.env.example` a `apps/mobile-web/.env` y completa:
     - `VITE_API_URL=http://localhost:3000`
     - `VITE_DEV_LOGIN=true` *(muestra el botón discreto de acceso de prueba en `/login`)*.
     - `VITE_OTA_MANIFEST_URL` *(URL de tu repositorio en GitHub Releases)*.

---

## 3. Base de datos y Migraciones (PostgreSQL + Prisma)

### Levantar / detener PostgreSQL (Docker)
```bash
# Encender contenedor fio-postgres (puerto 5433)
pnpm db:up

# Apagar contenedor (conserva los datos en el volumen)
pnpm db:down
```

### Aplicar migraciones existentes
Ejecútalo cada vez que hagas `git pull` y haya nuevas migraciones en `apps/api/prisma/migrations`:
```bash
pnpm --filter api exec prisma migrate deploy
```

### Crear una nueva migración (cuando edites `schema.prisma`)
```bash
pnpm --filter api exec prisma migrate dev --name descripcion_del_cambio
```

### Regenerar cliente de Prisma (si TypeScript no reconoce campos nuevos)
```bash
pnpm --filter api exec prisma generate
```

### Ver y editar tablas visualmente (Prisma Studio)
```bash
pnpm --filter api exec prisma studio
```

### Reiniciar la base de datos local desde cero (BORRA todos los datos)
```bash
pnpm --filter api exec prisma migrate reset
```

---

## 4. Ejecutar el proyecto en desarrollo

Con PostgreSQL encendido (`pnpm db:up`), abre dos terminales en la raíz:

```bash
# Terminal 1: Backend API (http://localhost:3000)
pnpm --filter api start:dev
```

```bash
# Terminal 2: Frontend Móvil/Web (http://localhost:5173)
pnpm --filter mobile-web dev
```

- **Verificar API:** `http://localhost:3000/api/health` debe responder `{"status":"ok","db":"up"}`.
- **Probar App:** abre `http://localhost:5173/login` y activa la vista móvil en DevTools (`F12` → `Ctrl + Shift + M`, ancho `390px`).
- *Nota:* si modificas archivos en `packages/shared`, ejecuta `pnpm --filter @fio/shared build` para reflejar los cambios en `api` y `mobile-web`.

---

## 5. Probar en celular Android (Capacitor)

### Sincronizar cambios web hacia el proyecto Android
Cada vez que cambies el frontend o instales un plugin de Capacitor:
```bash
pnpm --filter mobile-web build
pnpm --filter mobile-web exec cap sync android
```

### Correr en un teléfono físico por USB (con depuración USB activada)
```bash
cd apps/mobile-web
npx cap run android -l --external
```
> **Importante:** Para probar Google OAuth desde un teléfono real, Google exige que la API sea accesible por **HTTPS** (no acepta IPs locales HTTP). Usa un túnel HTTPS (ej. Cloudflare Tunnel / ngrok) y apunta `VITE_API_URL` a esa URL.

---

## 6. Verificación, Tests y Calidad

```bash
# Ejecutar todos los tests unitarios del backend
pnpm --filter api test

# Verificar tipos en todo el monorepo
pnpm typecheck

# Compilar todo el monorepo
pnpm build

# Linter
pnpm lint
```

---

## 7. Flujo de Git y Releases (APK + OTA)

- **`master` / `main`:** Código estable para producción y releases. No hacer commits directos.
- **`develop`:** Rama de integración donde se prueban las features terminadas.
- **`feat/<nombre>` / `fix/<nombre>` / `chore/<nombre>`:** Ramas de trabajo.

### Publicar una nueva versión (dispara GitHub Actions → APK + Bundle OTA)
```bash
git checkout master
git merge --no-ff develop
git push origin master
git tag -a v0.2.0 -m "Release v0.2.0"
git push origin v0.2.0
```