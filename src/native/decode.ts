import type {
  BaseBarrelReexport,
  BaseCodeFileDetails,
  BaseDynamicImport,
  BaseExport,
  BaseFileDetails,
  BaseModuleSpecifierQuery,
  BaseSingleImport,
} from '../types/base.js';
import { splitSpecifierQuery } from '../util/code.js';
import { exitWithInternalError } from '../util/error.js';
import { debug } from '../util/logging.js';
import type { NativeExtraction } from './binding.js';

// What a file turned out to be, as `native/src/lib.rs` writes it
const FILE_UNPARSEABLE = 0;
const FILE_CODE = 1;

type DecodeOptions = {
  getEntryPointSpecifier: (filePath: string) => string | undefined;
  isExternallyImportedCheck: (filePath: string) => boolean;
  /** The time the files were read at, which each entry records */
  lastUpdatedAt: number;
};

/**
 * Turns the native binding's result into the entries that `computeFileDetails`
 * builds, one for each of `filePaths`, in the same order. The order of the
 * reads below is the wire format, which `native/src/lib.rs` writes.
 */
export function decodeExtraction(
  { numbers, stringIds, strings: stringsJson }: NativeExtraction,
  filePaths: string[],
  {
    getEntryPointSpecifier,
    isExternallyImportedCheck,
    lastUpdatedAt,
  }: DecodeOptions
): BaseFileDetails[] {
  const strings = JSON.parse(stringsJson) as string[];
  let numberIndex = 0;
  let stringIndex = 0;

  const nextString = () => strings[stringIds[stringIndex++]];
  const nextRange = (): [number, number] => [
    numbers[numberIndex++],
    numbers[numberIndex++],
  ];
  const nextFlag = () => numbers[numberIndex++] === 1;

  // A specifier's query hint is split off once for each distinct specifier
  const specifierFields: Array<
    ({ moduleSpecifier: string } & BaseModuleSpecifierQuery) | undefined
  > = [];
  const nextSpecifierFields = () => {
    const stringId = stringIds[stringIndex++];
    return (specifierFields[stringId] ??= splitSpecifierQuery(
      strings[stringId]
    ));
  };

  const results: BaseFileDetails[] = [];
  for (const filePath of filePaths) {
    const kind = numbers[numberIndex++];
    if (kind === FILE_UNPARSEABLE) {
      debug(
        `${filePath} contains syntax errors and cannot be analyzed until it changes`
      );
      results.push({ fileType: 'unparseable' });
      continue;
    }
    /* istanbul ignore if */
    if (kind !== FILE_CODE) {
      exitWithInternalError(nextString(), { filePath, range: [0, 0] });
    }

    const singleImportCount = numbers[numberIndex++];
    const barrelImportCount = numbers[numberIndex++];
    const dynamicImportCount = numbers[numberIndex++];
    const sideEffectImportCount = numbers[numberIndex++];
    const singleReexportCount = numbers[numberIndex++];
    const barrelReexportCount = numbers[numberIndex++];
    const exportCount = numbers[numberIndex++];

    const entryPointSpecifier = getEntryPointSpecifier(filePath);
    const isEntryPoint = entryPointSpecifier !== undefined;
    const isExternallyImported = isExternallyImportedCheck(filePath);
    const fileDetails: BaseCodeFileDetails = {
      fileType: 'code',
      lastUpdatedAt,
      singleImports: [],
      barrelImports: [],
      dynamicImports: [],
      sideEffectImports: [],
      singleReexports: [],
      barrelReexports: [],
      exports: [],
      entryPointSpecifier,
      isExternallyImported,
    };

    for (let i = 0; i < singleImportCount; i++) {
      const fields = nextSpecifierFields();
      const entry: BaseSingleImport = {
        type: 'singleImport',
        importName: nextString(),
        importAlias: nextString(),
        statementNodeRange: nextRange(),
        moduleSpecifierNodeRange: nextRange(),
        symbolNodeRange: nextRange(),
        moduleSpecifier: fields.moduleSpecifier,
        isTypeImport: nextFlag(),
      };
      if (fields.moduleSpecifierQuery !== undefined) {
        entry.moduleSpecifierQuery = fields.moduleSpecifierQuery;
      }
      fileDetails.singleImports.push(entry);
    }

    for (let i = 0; i < barrelImportCount; i++) {
      const fields = nextSpecifierFields();
      fileDetails.barrelImports.push({
        type: 'barrelImport',
        importAlias: nextString(),
        statementNodeRange: nextRange(),
        moduleSpecifierNodeRange: nextRange(),
        symbolNodeRange: nextRange(),
        ...fields,
        isTypeImport: nextFlag(),
      });
    }

    for (let i = 0; i < dynamicImportCount; i++) {
      // A dynamic import whose specifier isn't a string literal keeps its
      // entry, with an undefined specifier
      const fields: Pick<
        BaseDynamicImport,
        'moduleSpecifier' | 'moduleSpecifierQuery'
      > = nextFlag() ? nextSpecifierFields() : { moduleSpecifier: undefined };
      fileDetails.dynamicImports.push({
        type: 'dynamicImport',
        statementNodeRange: nextRange(),
        moduleSpecifierNodeRange: nextRange(),
        ...fields,
      });
    }

    for (let i = 0; i < sideEffectImportCount; i++) {
      const fields = nextSpecifierFields();
      fileDetails.sideEffectImports.push({
        type: 'sideEffectImport',
        statementNodeRange: nextRange(),
        moduleSpecifierNodeRange: nextRange(),
        ...fields,
      });
    }

    for (let i = 0; i < singleReexportCount; i++) {
      const fields = nextSpecifierFields();
      fileDetails.singleReexports.push({
        type: 'singleReexport',
        ...fields,
        importName: nextString(),
        exportName: nextString(),
        statementNodeRange: nextRange(),
        moduleSpecifierNodeRange: nextRange(),
        symbolNodeRange: nextRange(),
        isTypeReexport: nextFlag(),
        isEntryPoint,
        isExternallyImported,
      });
    }

    for (let i = 0; i < barrelReexportCount; i++) {
      const fields = nextSpecifierFields();
      // Only `export * as name` writes a name, and has a range for it
      const exportName = nextFlag() ? nextString() : undefined;
      const statementNodeRange = nextRange();
      const moduleSpecifierNodeRange = nextRange();
      const symbolNodeRange = nextRange();
      const entry: BaseBarrelReexport = {
        type: 'barrelReexport',
        ...fields,
        ...(exportName !== undefined
          ? { exportName, symbolNodeRange }
          : { exportName: undefined }),
        isTypeReexport: nextFlag(),
        isEntryPoint,
        isExternallyImported,
        statementNodeRange,
        moduleSpecifierNodeRange,
      };
      fileDetails.barrelReexports.push(entry);
    }

    for (let i = 0; i < exportCount; i++) {
      const exportName = nextString();
      const indirectExportOfAlias = nextFlag() ? nextString() : undefined;
      const entry: BaseExport = {
        type: 'export',
        exportName,
        isEntryPoint,
        isExternallyImported,
        statementNodeRange: nextRange(),
        symbolNodeRange: nextRange(),
        isTypeExport: nextFlag(),
      };
      if (indirectExportOfAlias !== undefined) {
        entry.indirectExportOfAlias = indirectExportOfAlias;
      }
      fileDetails.exports.push(entry);
    }

    results.push(fileDetails);
  }
  return results;
}
