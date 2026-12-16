CREATE TABLE `activity` (
	`n` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`team` text NOT NULL,
	`actor` text NOT NULL,
	`author` text NOT NULL,
	`at` integer NOT NULL,
	`kind` text NOT NULL,
	`summary` text NOT NULL,
	`version` integer NOT NULL,
	FOREIGN KEY (`team`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `version_log` ON `activity` (`team`,`version`);--> statement-breakpoint
CREATE TABLE `cards` (
	`team` text NOT NULL,
	`id` text NOT NULL,
	`revision` integer NOT NULL,
	`assignee` text NOT NULL,
	`updated` integer NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`team`, `id`),
	FOREIGN KEY (`team`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `assigned_cards` ON `cards` (`team`,`assignee`,`id`);--> statement-breakpoint
CREATE TABLE `identifiers` (
	`team` text NOT NULL,
	`fingerprint` text NOT NULL,
	`card` text NOT NULL,
	PRIMARY KEY(`team`, `fingerprint`),
	FOREIGN KEY (`team`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `card_keys` ON `identifiers` (`team`,`card`);--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`team` text NOT NULL,
	`token` text NOT NULL,
	`recipient` text NOT NULL,
	`role` text NOT NULL,
	`expires` integer NOT NULL,
	`created` integer NOT NULL,
	`state` text NOT NULL,
	FOREIGN KEY (`team`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token_unique` ON `invitations` (`token`);--> statement-breakpoint
CREATE INDEX `pending_invites` ON `invitations` (`team`,`state`,`expires`);--> statement-breakpoint
CREATE TABLE `members` (
	`team` text NOT NULL,
	`person` text NOT NULL,
	`role` text NOT NULL,
	`joined` integer NOT NULL,
	PRIMARY KEY(`team`, `person`),
	FOREIGN KEY (`team`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `person_teams` ON `members` (`person`,`team`);--> statement-breakpoint
CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`subject` text NOT NULL,
	`name` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `people_subject_unique` ON `people` (`subject`);--> statement-breakpoint
CREATE TABLE `teams` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created` integer NOT NULL,
	`version` integer NOT NULL,
	`marker` text NOT NULL
);
