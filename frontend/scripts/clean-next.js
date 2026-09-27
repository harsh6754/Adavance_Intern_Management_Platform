const fs = require('node:fs');

fs.rmSync('.next-dev', { recursive: true, force: true });