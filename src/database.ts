import knex from 'knex';
import { databaseConfig } from './config/database';

// One bounded pool per execution environment, shared by models and health checks.
export default knex(databaseConfig);
