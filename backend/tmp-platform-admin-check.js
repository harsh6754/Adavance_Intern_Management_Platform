require('dotenv').config();
const fetch = require('node:fetch');
const base = 'http://localhost:4000/api';

(async () => {
  try {
    const loginRes = await fetch(`${base}/auth/admin-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ loginId: 'platform@admin.local', password: 'Admin@12345' }),
    });
    const loginData = await loginRes.json();
    console.log('login status', loginRes.status);
    console.log(loginData.error ? `error: ${loginData.error}` : `token: ${!!loginData.token}`);
    if (!loginData.token) return;

    const listRes = await fetch(`${base}/company/list/all`, {
      headers: { authorization: `Bearer ${loginData.token}` },
    });
    const listData = await listRes.json();
    console.log('list status', listRes.status);
    console.log(JSON.stringify(listData, null, 2));
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
})();
