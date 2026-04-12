#!/usr/bin/env bun
/**
 * Create a local PostgreSQL role and database for development.
 *
 * Usage:
 *   bun db/scripts/create-db-user.ts
 *   bun db/scripts/create-db-user.ts --db-user postgres --db-password postgres --db-name example
 *   bun db/scripts/create-db-user.ts --admin-user postgres --admin-password postgres
 *
 * The script will use DATABASE_URL if available to infer host/port/db-name.
 * Pass explicit flags to override values.
 */

import postgres from "postgres";

const args = parseArgs(process.argv.slice(2));

const envUrl = process.env.DATABASE_URL;
const parsedUrl = envUrl ? parseDatabaseUrl(envUrl) : {};

const host = args.host ?? process.env.PG_HOST ?? parsedUrl.host ?? "localhost";
const port = args.port ?? process.env.PG_PORT ?? parsedUrl.port ?? "5432";
const adminUser = args.adminUser ?? process.env.PG_ADMIN_USER ?? "postgres";
const adminPassword = args.adminPassword ?? process.env.PG_ADMIN_PASSWORD ?? "";
const adminDatabase = args.adminDatabase ?? "postgres";
const dbUser =
  args.dbUser ?? process.env.PG_DB_USER ?? parsedUrl.user ?? "postgres";
const dbPassword = args.dbPassword ?? process.env.PG_DB_PASSWORD ?? "postgres";
const dbName =
  args.dbName ?? process.env.PG_DB_NAME ?? parsedUrl.database ?? "example";

function parseArgs(values) {
  const result = {};
  for (let i = 0; i < values.length; i += 1) {
    const arg = values[i];
    if (arg.startsWith("--")) {
      const [name, rawValue] = arg.split("=");
      if (rawValue !== undefined) {
        result[name.slice(2)] = rawValue;
      } else {
        const next = values[i + 1];
        if (next && !next.startsWith("--")) {
          result[name.slice(2)] = next;
          i += 1;
        } else {
          result[name.slice(2)] = "true";
        }
      }
    }
  }
  return result;
}

function parseDatabaseUrl(url) {
  try {
    const parsed = new URL(url);
    return {
      host: parsed.hostname,
      port: parsed.port || "5432",
      user: parsed.username || undefined,
      password: parsed.password || undefined,
      database: parsed.pathname?.slice(1) || undefined,
    };
  } catch {
    return {};
  }
}

function assertIdentifier(value, label) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)) {
    throw new Error(
      `${label} must be a simple identifier (letters, digits, underscore) and cannot start with a digit.`,
    );
  }
}

function quoteIdentifier(value) {
  // Double-quote identifier for PostgreSQL
  return `"${value.replace(/"/g, '""')}"`;
}

function quoteString(value) {
  return `'${value.replace(/'/g, "''")}'`;
}

assertIdentifier(adminUser, "admin-user");
assertIdentifier(dbUser, "db-user");
assertIdentifier(dbName, "db-name");

const adminClient = postgres({
  host,
  port,
  username: adminUser,
  password: adminPassword || undefined,
  database: adminDatabase,
  max: 1,
});

console.log("🔧 Creating PostgreSQL role and database...");
console.log(
  `host=${host} port=${port} adminUser=${adminUser} adminDatabase=${adminDatabase}`,
);
console.log(`dbUser=${dbUser} dbName=${dbName}`);

try {
  const roleExists = (
    await adminClient.sql`SELECT 1 FROM pg_roles WHERE rolname=${dbUser}`
  )[0];
  if (!roleExists) {
    console.log(`✨ Creating role ${dbUser}`);
    await adminClient.unsafe(
      `CREATE ROLE ${quoteIdentifier(dbUser)} WITH LOGIN PASSWORD ${quoteString(dbPassword)}`,
    );
  } else {
    console.log(`ℹ️  Role ${dbUser} already exists`);
  }

  const dbExists = (
    await adminClient.sql`SELECT 1 FROM pg_database WHERE datname=${dbName}`
  )[0];
  if (!dbExists) {
    console.log(`✨ Creating database ${dbName}`);
    await adminClient.unsafe(
      `CREATE DATABASE ${quoteIdentifier(dbName)} OWNER ${quoteIdentifier(dbUser)}`,
    );
  } else {
    console.log(`ℹ️  Database ${dbName} already exists`);
  }

  console.log("✅ Database setup completed.");
} catch (error) {
  console.error("❌ Failed to create role/database:");
  console.error(error);
  process.exitCode = 1;
} finally {
  await adminClient.end();
}
