-- Fold icon, icon_kind and icon_color into one typed JSON icon. Altered in place so the
-- triggers that reference projects survive.
ALTER TABLE `projects` ADD `icon_json` text DEFAULT '{"kind":"automatic","color":"neutral"}' NOT NULL;--> statement-breakpoint
UPDATE `projects` SET `icon_json` = CASE
  WHEN `icon` IS NULL THEN json_object('kind', 'automatic', 'color', `icon_color`)
  ELSE json_object('kind', `icon_kind`, 'value', `icon`, 'color', `icon_color`)
END;--> statement-breakpoint
ALTER TABLE `projects` DROP COLUMN `icon`;--> statement-breakpoint
ALTER TABLE `projects` DROP COLUMN `icon_kind`;--> statement-breakpoint
ALTER TABLE `projects` DROP COLUMN `icon_color`;--> statement-breakpoint
ALTER TABLE `projects` RENAME COLUMN `icon_json` TO `icon`;
