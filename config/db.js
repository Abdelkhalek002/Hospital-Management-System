import mysql from "mysql2/promise";
import dotenv from "dotenv";
dotenv.config();

const isTesting = process.env.NODE_ENV === "testing";
let database =
  process.env.NODE_ENV === "development" ? process.env.DEV_DB : process.env.PROD_DB;
if (isTesting) {
  database = process.env.TEST_DB?.trim();
  const otherDatabases = [process.env.DEV_DB, process.env.PROD_DB]
    .map((name) => name?.trim().toLowerCase());
  if (!database || otherDatabases.includes(database.toLowerCase())) {
    throw new Error("TEST_DB must name a database separate from DEV_DB and PROD_DB.");
  }
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: isTesting ? Number(process.env.TEST_DB_PORT || 3306) : undefined,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  //keepAliveInitialDelayMs: 0,
});

export default pool;
