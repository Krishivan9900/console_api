import type { Knex } from 'knex';
import { up as createEdges } from './20260501060701_create_chatBotEdge_table';
import { up as createStoredSessions } from './20260711040357_create_stored_session_data_table';
import { up as createAssignments } from './20260707014728_create_contact_assignment_table';

// Add the runtime fields missing from the legacy database snapshot. Existing
// rows and legacy camel-case timestamps are retained.
export async function up(knex: Knex): Promise<void> {
  if (!await knex.schema.hasTable('chat_bot_edge')) await createEdges(knex);
  if (!await knex.schema.hasTable('stored_sessiond_data')) await createStoredSessions(knex);
  if (!await knex.schema.hasTable('contact_assignments')) await createAssignments(knex);
  await knex.raw(`
    ALTER TABLE chat_bot ADD COLUMN IF NOT EXISTS name varchar(255),
      ADD COLUMN IF NOT EXISTS flow_type varchar(50) DEFAULT 'menu';
    ALTER TABLE chat_bot_node ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
      ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
    ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS "phoneNumberId" varchar(255),
      ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id),
      ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS current_node_id uuid,
      ADD COLUMN IF NOT EXISTS current_flow varchar(50),
      ADD COLUMN IF NOT EXISTS variables jsonb DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS completed_at timestamptz,
      ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS parent_user_id uuid REFERENCES users(id),
      ADD COLUMN IF NOT EXISTS user_id varchar(255),
      ADD COLUMN IF NOT EXISTS native_language varchar(50),
      ADD COLUMN IF NOT EXISTS role_id varchar(255),
      ADD COLUMN IF NOT EXISTS user_role varchar(255),
      ADD COLUMN IF NOT EXISTS role_type varchar(255),
      ADD COLUMN IF NOT EXISTS image_url text,
      ADD COLUMN IF NOT EXISTS location jsonb,
      ADD COLUMN IF NOT EXISTS state varchar(255),
      ADD COLUMN IF NOT EXISTS state_info jsonb;
    ALTER TABLE contacts ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES users(id),
      ADD COLUMN IF NOT EXISTS phone_number_id varchar(255),
      ADD COLUMN IF NOT EXISTS custom_fields jsonb DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS role_type varchar(255),
      ADD COLUMN IF NOT EXISTS reference_id varchar(255),
      ADD COLUMN IF NOT EXISTS role_id varchar(255);
    ALTER TABLE contacts ALTER COLUMN assigned_to DROP NOT NULL;
    CREATE INDEX IF NOT EXISTS chat_sessions_active_phone_idx
      ON chat_sessions (phone_number, "phoneNumberId", updated_at DESC) WHERE active;
  `);
  // Some versions of the original migration required a column the runtime
  // never writes. Keep the column while allowing current_node_id instead.
  if (await knex.schema.hasColumn('chat_sessions', 'chat_bot_node')) {
    await knex.raw('ALTER TABLE chat_sessions ALTER COLUMN chat_bot_node DROP NOT NULL');
  }
  if (!await knex.schema.hasTable('chatbot_triggers')) {
    await knex.schema.createTable('chatbot_triggers', table => {
      table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      table.uuid('chatbot_id').notNullable().references('id').inTable('chat_bot').onDelete('CASCADE');
      table.string('phone_number_id').notNullable().references('phone_number_id').inTable('phone_numbers');
      table.string('trigger_word').notNullable();
      table.boolean('active').notNullable().defaultTo(false);
      table.timestamp('created_at').defaultTo(knex.fn.now());
      table.unique(['chatbot_id', 'phone_number_id', 'trigger_word']);
      table.index(['phone_number_id', 'active']);
    });
  }
}

export async function down(): Promise<void> {
  throw new Error('This additive repair retains live flow data; restore the pre-repair backup for rollback.');
}
