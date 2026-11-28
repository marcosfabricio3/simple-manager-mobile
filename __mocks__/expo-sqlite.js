// __mocks__/expo-sqlite.js
/* global jest */
export const openDatabaseSync = jest.fn(() => ({
  execSync: jest.fn(),
  execAsync: jest.fn(),
  closeSync: jest.fn(),
  runAsync: jest.fn(),
  getAllAsync: jest.fn(() => []),
  getFirstAsync: jest.fn(() => null),
  withTransactionAsync: jest.fn(async (cb) => {
    await cb();
  }),
}));
