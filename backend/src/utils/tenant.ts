export function normalizeCompanyCode(name: string): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 20) || 'COMPANY';
}

export function normalizeDomain(domain: string): string {
  return domain
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function getSchemaName(companyCode: string): string {
  return `tenant_${companyCode.toLowerCase()}`;
}

export function buildInternId(companyCode: string, sequence: number): string {
  return `${companyCode.toUpperCase()}-INT-${String(sequence).padStart(6, '0')}`;
}

export function buildPortalUrl(baseUrl: string, domain: string): string {
  const base = baseUrl.replace(/\/$/, '');
  return `${base}/${domain}`;
}

export function buildEmployeeId(companyCode: string, sequence: number): string {
  return `${companyCode.toUpperCase()}-EMP-${String(sequence).padStart(5, '0')}`;
}
