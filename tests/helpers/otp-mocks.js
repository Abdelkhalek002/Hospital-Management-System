import { beforeEach, mock } from "node:test";
import { mockRepository, stubMethods } from "./mocks.js";
import { otp, otpRecord, user } from "./fixtures.js";

export function mockOtpDependencies(repositoryUrl) {
  const account = { ...user, verified: false };
  const users = stubMethods({ findByEmail: async () => account });
  const repository = stubMethods({
    cleanupConsumedAndExpiredOtps: async () => {},
    findOtpByEmail: async () => otpRecord,
    upsertOtp: async () => {},
    invalidateOtp: async () => {},
    incrementAttempts: async () => {},
    activateUserAndConsumeOtp: async () => {},
    updatePasswordAndConsumeOtp: async () => {},
  });
  const bcrypt = stubMethods({
    hash: async (value) => `hashed:${value}`,
    compare: async (value) => value === otp,
  });
  const mail = stubMethods({
    sendActivationOtpMail: async () => {},
    sendOtpMail: async () => {},
  });

  beforeEach((t) => {
    t.mock.timers.enable({ apis: ["Date"], now: new Date(otpRecord.last_sent_at) });
  });

  mockRepository(import.meta.resolve("../../modules/user/user.repository.js"), users);
  mockRepository(repositoryUrl, repository);
  mock.module("bcrypt", { defaultExport: bcrypt });
  mock.module("crypto", { defaultExport: { randomInt: () => Number(otp) } });
  mock.module(import.meta.resolve("../../services/email.service.js"), { namedExports: mail });

  return { account, repository, bcrypt, mail };
}
