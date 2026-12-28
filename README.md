# Pre Cotizador Web — Juntas Illinois

Aplicación web que reemplaza el Excel precotizador comercial de exportación (FAV 33).

- **Frontend:** React + Vite, publicado en GitHub Pages.
- **Datos y acceso:** Supabase (PostgreSQL + login por enlace de email). Los datos no están en este repositorio.
- **Cálculo:** función `cotizar(cuenta, códigos[])` en la base de datos.
- **Configuración:** secretos del repositorio `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY` (Settings → Secrets and variables → Actions).

## Reglas de cálculo (aprobadas 18/12/2026)

- FOB sugerido = último precio facturado (solo *Factura E*, cantidad > 0, precio > 0), en cascada cuenta → país → general.
- Costo total = Costo primo + Indirectos + % gasto variable del FOB (parámetro editable).
- % Margen = (FOB − Costo total) / FOB · Markup = FOB / Costo total − 1.
- Competencia Taranto: precio del país del cliente si existe, si no el general. Variación = FOB / FOB Taranto − 1.
- Los códigos repetidos se resaltan en amarillo.

## Desarrollo local

Crear `.env.local` con `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY`, luego `npm install && npm run dev`.
