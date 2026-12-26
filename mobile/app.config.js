// Everything lives in app.json. This file only adds the Firebase file when it is there, so the project
// still starts (and Expo Go still works) without a Firebase project. See README.md "Phone push alerts".
const fs = require('fs');
const path = require('path');

const FILE = './google-services.json';

module.exports = ({ config }) =>
  fs.existsSync(path.join(__dirname, FILE)) ? { ...config, android: { ...config.android, googleServicesFile: FILE } } : config;
