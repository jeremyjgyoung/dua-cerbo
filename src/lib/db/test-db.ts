// Opens a fresh in-memory database with the full schema. For tests only.

import { createDb, type Db } from './driver';
import { migrate } from './migrate';
import { createNodeDriver } from './node-driver';
import { MIGRATIONS } from './schema';

export async function openTestDb(): Promise<Db> {
	const driver = createNodeDriver();
	const info = await driver.open();
	await migrate(driver, MIGRATIONS);
	return createDb(driver, info);
}
