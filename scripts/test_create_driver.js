const http = require('http');
const https = require('https');

function makeRequest(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const u = new URL(url);
    const requestOptions = {
      method: options.method || 'GET',
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + (u.search || ''),
      headers: options.headers || {}
    };

    const req = lib.request(requestOptions, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        const contentType = res.headers['content-type'] || '';
        if (contentType.includes('application/json')) {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(data) });
          } catch (e) {
            resolve({ status: res.statusCode, body: data });
          }
        } else {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });

    req.on('error', (err) => reject(err));

    if (body) {
      req.write(body);
    }
    req.end();
  });
}

(async () => {
  try {
    const base = 'http://localhost:3001';
    // Login as admin
    let r = await makeRequest(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' } }, JSON.stringify({ email: 'jacobmusungwa@gmail.com', password: 'lexie', role: 'admin' }));
    console.log('Login status:', r.status, r.body);
    if (!r.body || !r.body.token) process.exit(1);
    const token = r.body.token;

    // Create a test driver
    const email = `jm102285@students.cavendish.co.zm`;
    const driverPassword = 'lexie';
    r = await makeRequest(base + '/api/drivers', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` } }, JSON.stringify({ email, password: driverPassword, name: 'API Test Driver' }));
    console.log('Create status:', r.status, r.body);

    // Attempt to login as the created driver via API
    const loginAsDriver = await makeRequest(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' } }, JSON.stringify({ email, password: driverPassword, role: 'driver' }));
    console.log('Driver login attempt:', loginAsDriver.status, loginAsDriver.body);

    // List drivers
    r = await makeRequest(base + '/api/drivers', { method: 'GET', headers: { 'Authorization': `Bearer ${token}` } });
    console.log('List status:', r.status);
    if (Array.isArray(r.body)) {
      console.log('Drivers count:', r.body.length);
      console.log('Top 5 drivers:', r.body.slice(0,5));
    } else {
      console.log('Drivers response body:', r.body);
    }

    process.exit(0);
  } catch (err) {
    console.error('Error during API test:', err);
    process.exit(2);
  }
})();