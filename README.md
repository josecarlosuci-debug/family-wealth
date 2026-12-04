# Family Wealth — Finanzas y Patrimonio

Aplicación web *local-first* para la gestión financiera y patrimonial familiar. Funciona sin servidor ni conexión: un único fichero HTML que guarda los datos en el navegador (IndexedDB).

## Arquitectura
- React 19 + TypeScript, Vite, Tailwind CSS 4, Apache ECharts, SheetJS (`@e965/xlsx`), Dexie (IndexedDB).
- `src/engine/`: motor de cálculo centralizado (`metrics.ts`), préstamos (`loan.ts`), clasificación (`classify.ts`), importadores (`importers.ts`, `sync.ts`), proyecciones y copias de seguridad.
- `src/pages/`: una pantalla por módulo. Todas leen del mismo `Model`, de modo que las cifras cuadran entre módulos.
- Política de seguridad (CSP) con `connect-src 'none'`: la app no puede enviar datos por red.

## Desarrollo
```bash
npm install
npm run dev        # servidor de desarrollo
npm test           # pruebas unitarias
npm run build      # genera dist/index.html autocontenido
```
Para regenerar la copia inicial a partir de los Excel (descifrados, en una carpeta privada fuera del repositorio):
`FW_DATA=/ruta/privada FW_OUT=/ruta/copia.json npx vitest run scripts/seed.test.ts`

**No incluyas nunca datos reales en el repositorio** (`.gitignore` excluye .xlsx, .csv y copias).
