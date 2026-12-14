import { join } from 'node:path';

import { expect, it } from 'vitest';

import { getTypeScriptSettings } from '../../typescript.js';

const TEST_PACKAGE_DIR = join(import.meta.dirname, 'project');

it('Returns undefined mapping when only outDir is set (rootDir missing)', () => {
  const result = getTypeScriptSettings(TEST_PACKAGE_DIR);

  expect(result.mapping).toBeUndefined();
});
