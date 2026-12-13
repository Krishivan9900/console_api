import createBaseApp from '@surefy/server';
import ApiRoute from './routes/api.route';

// App construction never opens a port, starts workers, or schedules timers.
export default function createApp() {
  return createBaseApp([{ basePath: '/v1', route: ApiRoute }]);
}
