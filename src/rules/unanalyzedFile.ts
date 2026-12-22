import { realpathSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { getPackageInfo } from '../module/module.js';
import { getPackageSettingsForFile } from '../settings/settings.js';
import { isPathWithinDir } from '../util/files.js';
import { debug, warn } from '../util/logging.js';

// Every rule asks about each file it lints, so a file is explained the first
// time only
const explainedFiles = new Set<string>();

// The roots the symlink warning was given for. One file is enough to notice the
// problem, and every other file of the same root has it too
const rootsWarnedAbout = new Set<string>();

export function _testOnlyResetUnanalyzedFiles() {
  explainedFiles.clear();
  rootsWarnedAbout.clear();
}

/**
 * Says in the debug log why a linted file isn't analyzed, which leaves every
 * rule with nothing to do for it. Returns whether this is the first time the
 * file is explained.
 */
export function explainUnanalyzedFile(filePath: string, reason: string) {
  if (explainedFiles.has(filePath)) {
    return false;
  }
  explainedFiles.add(filePath);
  debug(`${filePath} is not analyzed, because ${reason}`);
  return true;
}

/**
 * Explains a linted file that is in no package. Many projects lint files that
 * are rightly outside every package, so only the debug log says so, unless a
 * symlink is the cause.
 */
export function explainFileInNoPackage(filePath: string, repoRootDir: string) {
  const isFirstTime = explainUnanalyzedFile(
    filePath,
    `it is in none of the packages analyzed for the root ${repoRootDir}`
  );
  if (isFirstTime && !rootsWarnedAbout.has(repoRootDir)) {
    warnAboutSymlink(filePath, repoRootDir);
  }
}

// Files are matched by path, so a project whose root is written one way and
// whose files are linted another way, such as in an editor that opened it
// through a symlink, matches no file. Warns when that is why a file is in no
// package.
function warnAboutSymlink(filePath: string, repoRootDir: string) {
  // A symlink inside the project isn't what sets the two apart
  if (isPathWithinDir(repoRootDir, filePath)) {
    return;
  }

  // Not the native version, which can also change the letter case of a path
  let realRootDir: string;
  let realFilePath: string;
  try {
    realRootDir = realpathSync(repoRootDir);
    realFilePath = realpathSync(filePath);
  } catch {
    // The file isn't on disk, such as one an editor hasn't saved yet
    return;
  }

  // With no symlink in either path, something else sets them apart. On Windows
  // that can be letter case, which `relative` ignores there
  if (realRootDir === repoRootDir && realFilePath === resolve(filePath)) {
    return;
  }

  // The path the file has when it is reached the way the root is. A file that
  // isn't analyzed at that path either is skipped for another reason.
  const pathFromRoot = join(repoRootDir, relative(realRootDir, realFilePath));
  const packageSettings = getPackageSettingsForFile(pathFromRoot);
  if (
    !packageSettings ||
    getPackageInfo(packageSettings.packageRootDir).files.get(pathFromRoot)
      ?.fileType !== 'code'
  ) {
    return;
  }

  rootsWarnedAbout.add(repoRootDir);
  warn(
    `Files such as ${filePath} aren't analyzed, because a symlink makes their paths differ from the root in your settings, ${repoRootDir}. Use real paths for both: ${realRootDir} in your settings, and ${realFilePath} for this file, by opening or linting the project at its real path`
  );
}
