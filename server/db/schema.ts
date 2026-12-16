import {sqliteTable,text,integer,primaryKey,index,uniqueIndex} from 'drizzle-orm/sqlite-core';

// ChatGPT subjects never leave the server. All references exposed to the UI are opaque UUIDs.
export const people = sqliteTable('people', {
  id:text('id').primaryKey(), subject:text('subject').notNull().unique(),
  name:text('name').notNull(), created:integer('created').notNull(),
});
export const teams = sqliteTable('teams', {
  id:text('id').primaryKey(),name:text('name').notNull(),created:integer('created').notNull(),
  version:integer('version').notNull(), marker:text('marker').notNull()
});
export const members = sqliteTable('members', {
  team:text('team').notNull().references(()=>teams.id),person:text('person').notNull().references(()=>people.id),
  role:text('role').notNull(), joined:integer('joined').notNull()
},t=>[primaryKey({columns:[t.team,t.person]}),index('person_teams').on(t.person,t.team)]);
export const invitations = sqliteTable('invitations', {
  id:text('id').primaryKey(), team:text('team').notNull().references(()=>teams.id),
  token:text('token').notNull().unique(), recipient:text('recipient').notNull(),
  role:text('role').notNull(),expires:integer('expires').notNull(),created:integer('created').notNull(),
  state:text('state').notNull()
},t=>[index('pending_invites').on(t.team,t.state,t.expires)]);
export const cards = sqliteTable('cards', {
  team:text('team').notNull().references(()=>teams.id), id:text('id').notNull(),revision:integer('revision').notNull(),
  assignee:text('assignee').notNull(),updated:integer('updated').notNull(),data:text('data').notNull()
},t=>[primaryKey({columns:[t.team,t.id]}),index('assigned_cards').on(t.team,t.assignee,t.id)]);
export const identifiers = sqliteTable('identifiers', {
  team:text('team').notNull().references(()=>teams.id), fingerprint:text('fingerprint').notNull(), card:text('card').notNull()
},t=>[primaryKey({columns:[t.team,t.fingerprint]}),index('card_keys').on(t.team,t.card)]);
export const activity = sqliteTable('activity',{
  n:integer('n').primaryKey({autoIncrement:true}),team:text('team').notNull().references(()=>teams.id),
  actor:text('actor').notNull(),author:text('author').notNull(),
  at:integer('at').notNull(),kind:text('kind').notNull(),summary:text('summary').notNull(),version:integer('version').notNull()
},t=>[uniqueIndex('version_log').on(t.team,t.version)]);
export const chat=sqliteTable('chat',{
  n:integer('n').primaryKey({autoIncrement:true}),team:text('team').notNull().references(()=>teams.id),
  sender:text('sender').notNull(),peer:text('peer').notNull(),body:text('body').notNull(),at:integer('at').notNull()
},t=>[index('chat_recent').on(t.team,t.n)]);
