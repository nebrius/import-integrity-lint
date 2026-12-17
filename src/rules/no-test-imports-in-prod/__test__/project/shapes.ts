// The only `_testOnly` export here is a type, which the namespace object of an
// `import()` doesn't hold
export type _testOnlyShape = { size: number };

export const shape = { size: 1 };
