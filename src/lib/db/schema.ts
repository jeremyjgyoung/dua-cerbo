// The list of migrations, read from the .sql files next to this module.

import { toMigrations } from './migrate';

const files = import.meta.glob<string>('./migrations/*.sql', {
	query: '?raw',
	import: 'default',
	eager: true
});

export const MIGRATIONS = toMigrations(files);
