export { createControlApiApp } from './backend/control-api/app.ts';
export type { ControlApiApp, ControlApiOptions } from './backend/control-api/app.ts';

import { createControlApiApp } from './backend/control-api/app.ts';

if (process.env.BUSINESSFORGE_TEST_MODE !== '1') {
  createControlApiApp({ attachVite: true })
    .then((app) => {
      const port = 3000;
      const server = app.listen(port, '0.0.0.0', () => {
        console.log(`BusinessForge Studio server listening on http://0.0.0.0:${port}`);
      });

      const shutdown = () => {
        server.close(() => {
          app.store?.close();
          process.exit(0);
        });
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start BusinessForge Studio server:', err);
      process.exit(1);
    });
}
