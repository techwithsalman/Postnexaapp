const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { Client } = require('pg');

async function runStagingDbInspection() {
  console.log('=== POSTNEXA STAGING NEON DATABASE VERIFICATION ===\n');

  // 1. Locate environment file
  const stagingLocalPath = path.join(process.cwd(), '.env.staging.local');
  const envPath = path.join(process.cwd(), '.env');

  let envFileUsed = '';
  let rawUrl = '';

  if (fs.existsSync(stagingLocalPath)) {
    const parsed = dotenv.parse(fs.readFileSync(stagingLocalPath, 'utf8'));
    if (parsed.DATABASE_URL) {
      envFileUsed = '.env.staging.local (isolated staging)';
      rawUrl = parsed.DATABASE_URL;
    }
  }

  if (!rawUrl && fs.existsSync(envPath)) {
    const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
    if (parsed.DATABASE_URL) {
      envFileUsed = '.env (fallback)';
      rawUrl = parsed.DATABASE_URL;
    }
  }

  if (!rawUrl) {
    console.error('❌ ERROR: No DATABASE_URL found.');
    console.error('Please configure .env.staging.local with:');
    console.error('DATABASE_URL="postgresql://user:password@ep-...neon.tech/dbname?sslmode=require"\n');
    process.exit(1);
  }

  console.log(`Source Configuration: ${envFileUsed}`);

  // 2. Safely parse and sanitize URL for display
  try {
    const parsed = new URL(rawUrl);
    const maskedUser = parsed.username ? `${parsed.username.slice(0, 3)}***` : 'unspecified';
    const hasPassword = Boolean(parsed.password);

    console.log(`Target Protocol:      ${parsed.protocol}`);
    console.log(`Target Host:          ${parsed.host}`);
    console.log(`Target Database:      ${parsed.pathname}`);
    console.log(`Authenticated User:   ${maskedUser} (Password present: ${hasPassword})`);
    console.log(`SSL Mode:             ${parsed.searchParams.get('sslmode') || 'default'}`);
    console.log(`Connection Pooling:   ${parsed.host.includes('-pooler.') ? 'ENABLED (Neon Pooled)' : 'Direct Endpoint'}\n`);
  } catch (err) {
    console.error('❌ ERROR: Unable to parse DATABASE_URL as a valid URI.');
    process.exit(1);
  }

  // Strip channel_binding if present for serverless pooler compatibility
  const cleanUrl = rawUrl
    .replace('&channel_binding=require', '')
    .replace('channel_binding=require&', '')
    .replace('channel_binding=require', '');

  // 3. Connect with 15s connection timeout and 30s overall timeout
  console.log('Initiating read-only connection test (15s connection timeout, 30s overall limit)...');

  const client = new Client({
    connectionString: cleanUrl,
    connectionTimeoutMillis: 15000,
  });

  const overallTimer = setTimeout(() => {
    console.error('\n❌ EXECUTION TIMEOUT: Database query exceeded 30 seconds.');
    process.exit(1);
  }, 30000);

  try {
    const startTime = Date.now();
    await client.connect();
    const elapsedMs = Date.now() - startTime;
    console.log(`✅ Connection established successfully in ${elapsedMs}ms.\n`);

    // 4. Query Database Metadata (Read-Only)
    const metaRes = await client.query('SELECT current_database(), current_user, version()');
    const { current_database, current_user, version } = metaRes.rows[0];
    console.log(`Active Database: ${current_database}`);
    console.log(`Connected User:  ${current_user}`);
    console.log(`Server Engine:   ${version.split(',')[0]}\n`);

    // 5. Query Information Schema for Public Tables
    const tablesRes = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
    );
    const foundTables = tablesRes.rows.map((r) => r.table_name);
    console.log(`Found ${foundTables.length} public tables in database:`);
    if (foundTables.length > 0) {
      console.log(`- ${foundTables.join(', ')}\n`);
    } else {
      console.log('  (Database is currently empty - 0 tables found)\n');
    }

    // 6. Compare with Expected Prisma Schema Models
    const schemaPath = path.join(process.cwd(), 'prisma', 'schema.prisma');
    let expectedModels = [];
    if (fs.existsSync(schemaPath)) {
      const schemaText = fs.readFileSync(schemaPath, 'utf8');
      expectedModels = [...schemaText.matchAll(/^model\s+([A-Za-z0-9_]+)\s+\{/gm)].map((m) => m[1]);
    }

    const foundLower = new Set(foundTables.map((t) => t.toLowerCase()));
    const missingModels = expectedModels.filter(
      (model) => !foundTables.includes(model) && !foundLower.has(model.toLowerCase())
    );
    const presentModels = expectedModels.filter(
      (model) => foundTables.includes(model) || foundLower.has(model.toLowerCase())
    );

    console.log('=== PRISMA SCHEMA VERIFICATION ===');
    console.log(`Total Expected Models: ${expectedModels.length}`);
    console.log(`Present in Database:   ${presentModels.length}`);
    console.log(`Missing from Database: ${missingModels.length}`);

    if (missingModels.length > 0) {
      console.log('\nMissing Tables:');
      missingModels.forEach((m) => console.log(`  - ${m}`));
    } else {
      console.log('\n✅ All expected Prisma tables are present in the database!');
    }

    console.log('\n=== VERIFICATION COMPLETE (0 WRITE OPERATIONS PERFORMED) ===');
    await client.end();
  } catch (err) {
    console.error('\n❌ DATABASE CONNECTION FAILED:');
    console.error(`Name:    ${err.name}`);
    console.error(`Message: ${err.message}`);
    if (err.code) {
      console.error(`Code:    ${err.code}`);
    }
  } finally {
    clearTimeout(overallTimer);
    process.exit(0);
  }
}

runStagingDbInspection();
