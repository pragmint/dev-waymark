// Run any pending app-state migrations.
// The source is a read-only pipeline snapshot; Dev Waymark never manages its schema.
import { loadConfig } from '../src/config';
import { createAppStateRepo } from '../src/db/appState/factory';

const config = loadConfig();
const repo = createAppStateRepo(config.appDb);
await repo.migrate();
await repo.close();
