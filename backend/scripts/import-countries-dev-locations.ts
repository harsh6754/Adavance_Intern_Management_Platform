import dotenv from 'dotenv';
import path from 'path';
import { pool } from '../src/db';

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const BASE_URL = 'https://countries.dev';

type Country = { name: string; alpha2Code: string };
type PostalResult = {
  countryCode?: string;
  postalCode?: string;
  placeName?: string;
  admin1?: { name?: string };
};

async function json<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

async function postalCodesFromPage(code: string): Promise<string[]> {
  const response = await fetch(`${BASE_URL}/postal-code/${code}`);
  if (!response.ok) return [];
  const html = await response.text();
  return [...new Set([...html.matchAll(new RegExp(`/postal-code/${code}/([A-Za-z0-9-]+)`, 'g'))]
    .map(match => match[1]))];
}

async function run() {
  const countries = await json<Country[]>(`${BASE_URL}/countries`);
  const supportedCodes = await json<string[]>(`${BASE_URL}/postal/countries`);
  const client = await pool.connect();
  let imported = 0;

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS countries (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), name VARCHAR(100) NOT NULL UNIQUE, code VARCHAR(3)
      );
      ALTER TABLE countries ADD COLUMN IF NOT EXISTS code VARCHAR(3);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_countries_code ON countries(code) WHERE code IS NOT NULL;
      CREATE TABLE IF NOT EXISTS states (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), country_id UUID NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
        name VARCHAR(100) NOT NULL, UNIQUE(country_id, name)
      );
      CREATE TABLE IF NOT EXISTS cities (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), state_id UUID NOT NULL REFERENCES states(id) ON DELETE CASCADE,
        name VARCHAR(100) NOT NULL, UNIQUE(state_id, name)
      );
      CREATE TABLE IF NOT EXISTS postal_codes (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), city_id UUID NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
        code VARCHAR(20) NOT NULL, UNIQUE(city_id, code)
      );
    `);

    for (const country of countries) {
      if (!country.name || !country.alpha2Code) continue;
      await client.query(
        `INSERT INTO countries (name, code) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET code = EXCLUDED.code`,
        [country.name, country.alpha2Code.toUpperCase()]
      );
    }

    for (const countryCode of supportedCodes) {
      const code = countryCode.toUpperCase();
      try {
        const postalCodes = await postalCodesFromPage(code);
        for (const postalCode of postalCodes) {
          const records = await json<PostalResult[]>(`${BASE_URL}/postal/${code}/${postalCode}`);
          for (const record of records) {
          const stateName = record.admin1?.name?.trim();
          const cityName = record.placeName?.trim();
          const resolvedCode = record.countryCode?.toUpperCase() || code;
          if (!stateName || !cityName || !record.postalCode) continue;

          const countryRow = await client.query('SELECT id FROM countries WHERE code = $1', [resolvedCode]);
          if (!countryRow.rows[0]) continue;
          const stateRow = await client.query(
            `INSERT INTO states (country_id, name) VALUES ($1, $2)
             ON CONFLICT (country_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
            [countryRow.rows[0].id, stateName]
          );
          const cityRow = await client.query(
            `INSERT INTO cities (state_id, name) VALUES ($1, $2)
             ON CONFLICT (state_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
            [stateRow.rows[0].id, cityName]
          );
          await client.query(
            `INSERT INTO postal_codes (city_id, code) VALUES ($1, $2)
             ON CONFLICT (city_id, code) DO NOTHING`,
            [cityRow.rows[0].id, record.postalCode]
          );
            imported += 1;
          }
        }
      } catch (error) {
        console.warn(`Skipping ${code}: ${(error as Error).message}`);
      }
    }

    console.log(`Imported ${imported} country/state/city/postal records exposed by countries.dev.`);
    console.log('The site exposes sample postal links, not a bulk export; run a GeoNames import for complete coverage.');
  } catch (error) {
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch(error => {
  console.error('Failed to import countries.dev location data:', error);
  process.exit(1);
});
