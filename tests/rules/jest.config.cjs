/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testTimeout: 20000,
  testMatch: ["<rootDir>/**/*.test.ts"],
};
