import { Hono } from 'hono';
import { serveStatic } from 'hono/bun';
import { loadConfig } from './src/config';
import { DuckdbSourceAdapter } from './src/db/source/duckdb';
import { initSourceAdapter } from './src/db/source/index';
import { createAppStateRepo } from './src/db/appState/factory';
import { initAppStateRepo } from './src/db/appState/index';
import { entitiesHandler, entitiesExportHandler } from './src/handlers/entitiesHandler';
import { entityDetailHandler } from './src/handlers/entityDetailHandler';
import { lineageRawHandler, lineageRowHandler } from './src/handlers/lineageHandler';
import {
  entityPresetsSaveHandler,
  entityPresetsUpdateHandler,
  entityPresetsDeleteHandler,
} from './src/handlers/entityPresetsHandler';
import {
  dashboardsPageHandler,
  dashboardCardsApiHandler,
  dashboardSaveHandler,
  dashboardUpdateHandler,
  dashboardReorderApiHandler,
  dashboardDeleteHandler,
  dashboardDuplicateHandler,
  dashboardAddVisualizationHandler,
  dashboardRemoveVisualizationHandler,
  visualizationCreateApiHandler,
  visualizationDeleteApiHandler,
  visualizationDetailApiHandler,
  visualizationDashboardsApiHandler,
  visualizationUpdateApiHandler,
} from './src/handlers/dashboardsHandler';
import {
  chartDataByIdHandler,
  chartDataPreviewHandler,
  presetFieldsHandler,
} from './src/handlers/chartDataHandler';
import {
  waymarksListApiHandler,
  waymarkCreateApiHandler,
  waymarkUpdateApiHandler,
  waymarkDeleteApiHandler,
} from './src/handlers/waymarksHandler';
import {
  testSeedPresetHandler,
  testClearPresetsHandler,
  testSeedVisualizationHandler,
  testSeedDashboardHandler,
  testClearDashboardsHandler,
} from './src/handlers/testSeedHandler';

const config = loadConfig();

const sourceAdapter = await DuckdbSourceAdapter.create(config.source.url);
await sourceAdapter.validate();
initSourceAdapter(sourceAdapter);

const appStateRepo = createAppStateRepo(config.appDb);
await appStateRepo.migrate();
if (config.testMode) {
  // Every e2e run starts with a clean app-state DB. SQLite `:memory:` is
  // already fresh per process; this matters for the devenv Postgres path
  // where the database persists state across runs. loadConfig has already refused
  // test mode unless the app DB is a disposable per-worker one.
  console.warn('DEV_WAYMARK_TEST_MODE=dangerous-reset: deleting all app-state data before startup');
  await appStateRepo.truncateData();
}
initAppStateRepo(appStateRepo);

const app = new Hono();

app.use('/*', serveStatic({ root: './public' }));

app.get('/', c => c.redirect('/entities'));
app.get('/entities', entitiesHandler);
app.get('/entities/export', entitiesExportHandler);
app.post('/entities/presets', entityPresetsSaveHandler);
app.post('/entities/presets/:id', entityPresetsUpdateHandler);
app.post('/entities/presets/:id/delete', entityPresetsDeleteHandler);
app.get('/entities/:id', entityDetailHandler);
app.get('/lineage/:table/:rowId', lineageRowHandler);
app.get('/lineage/:table/:rowId/raw', lineageRawHandler);

app.get('/visualizations', dashboardsPageHandler);
app.post('/visualizations/dashboards', dashboardSaveHandler);
app.post('/visualizations/dashboards/:id', dashboardUpdateHandler);
app.post('/visualizations/dashboards/:id/delete', dashboardDeleteHandler);
app.post('/visualizations/dashboards/:id/duplicate', dashboardDuplicateHandler);
app.post('/visualizations/dashboards/:id/visualizations', dashboardAddVisualizationHandler);
app.post(
  '/visualizations/dashboards/:id/visualizations/:vizId/delete',
  dashboardRemoveVisualizationHandler
);
app.post('/api/visualizations', visualizationCreateApiHandler);
app.get('/api/visualizations/:id', visualizationDetailApiHandler);
app.post('/api/visualizations/:id', visualizationUpdateApiHandler);
app.get('/api/visualizations/:id/dashboards', visualizationDashboardsApiHandler);
app.post('/api/visualizations/:id/delete', visualizationDeleteApiHandler);
app.get('/api/visualizations/:id/waymarks', waymarksListApiHandler);
app.post('/api/visualizations/:id/waymarks', waymarkCreateApiHandler);
app.post('/api/waymarks/:id', waymarkUpdateApiHandler);
app.post('/api/waymarks/:id/delete', waymarkDeleteApiHandler);

app.get('/api/dashboards/:id/cards', dashboardCardsApiHandler);
app.post('/api/dashboards/:id/reorder', dashboardReorderApiHandler);

app.get('/api/chart-data/:id', chartDataByIdHandler);
app.post('/api/chart-data/preview', chartDataPreviewHandler);
app.get('/api/preset-fields/:id', presetFieldsHandler);

if (config.testMode) {
  app.post('/test/presets', testSeedPresetHandler);
  app.post('/test/presets/clear', testClearPresetsHandler);
  app.post('/test/visualizations', testSeedVisualizationHandler);
  app.post('/test/dashboards', testSeedDashboardHandler);
  app.post('/test/dashboards/clear', testClearDashboardsHandler);
}

export default {
  port: config.port,
  fetch: app.fetch,
};
