import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('meta_webhook_events', table => {
    table.string('event_key', 255).primary();
    table.string('status', 20).notNullable().defaultTo('processing');
    table.integer('attempt_count').notNullable().defaultTo(1);
    table.timestamp('lease_expires_at').nullable();
    table.timestamp('processed_at').nullable();
    table.string('last_error', 120).nullable();
    table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());

    table.index(['status', 'lease_expires_at']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('meta_webhook_events');
}
