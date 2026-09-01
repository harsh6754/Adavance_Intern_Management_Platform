import dotenv from 'dotenv';
import path from 'path';
import { pool } from '../src/db';

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

type CountriesDevCountry = {
  name?: string;
  alpha2Code?: string;
  alpha3Code?: string;
};

async function run() {
  const response = await fetch('https://countries.dev/countries');
  if (!response.ok) throw new Error(`countries.dev returned HTTP ${response.status}`);

  const countries = await response.json() as CountriesDevCountry[];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('ALTER TABLE countries ADD COLUMN IF NOT EXISTS code VARCHAR(3)');
    await client.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_countries_code ON countries(code) WHERE code IS NOT NULL');

    for (const country of countries) {
      if (!country.name || !country.alpha2Code) continue;
      await client.query(
        `INSERT INTO countries (name, code) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET code = EXCLUDED.code`,
        [country.name, country.alpha2Code.toUpperCase()]
      );
    }
    await client.query('COMMIT');
    console.log(`Imported ${countries.length} countries and ISO alpha-2 codes from countries.dev.`);
    console.log('countries.dev does not expose bulk state/city/PIN data; use a GeoNames postal import for those tables.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((error) => {
  console.error('Failed to import countries.dev data:', error);
  process.exit(1);
});