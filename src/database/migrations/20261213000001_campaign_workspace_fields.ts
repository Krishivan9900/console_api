import { Knex } from 'knex';
export async function up(knex: Knex): Promise<void> {
  // Some installations already provisioned these fields outside migrations.
  for (const name of ['parameter_mapping', 'media_uploads', 'contact_filters']) {
    if (!await knex.schema.hasColumn('campaigns', name)) await knex.schema.alterTable('campaigns', table => { table.jsonb(name); });
  }
  if (!await knex.schema.hasColumn('campaigns', 'invalid_numbers_count')) await knex.schema.alterTable('campaigns', table => { table.integer('invalid_numbers_count').notNullable().defaultTo(0); });
}
export async function down(_knex: Knex): Promise<void> {
  // Preserve existing campaign history and externally provisioned columns.
}
