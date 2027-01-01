import "dotenv/config";

if (process.env.NODE_ENV !== "testing") {
  throw new Error("Run database tests with npm run test:integration.");
}

process.env.DISABLE_EMAIL = "true";
process.env.JWT_SECRET = "local-integration-test-secret";
process.env.JWT_EXPIRE_TIME = "1h";
