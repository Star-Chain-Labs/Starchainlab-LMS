const fs = require('fs');
const venv = require('path').join(__dirname, process.platform === 'win32' ? '.venv-voice/Scripts/python.exe' : '.venv-voice/bin/python');

module.exports = {
  apps: [
    {
      name: 'starchain-crm',
      script: 'npm',
      args: 'start',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        AUTO_TASKS: 'true',
      },
      max_memory_restart: '1G',
    },
    {
      name: 'starchain-calling',
      script: 'npm',
      args: 'run calling',
      env: {
        NODE_ENV: 'production',
        CALLING_SERVICE_PORT: 8090,
        CALLING_SERVICE_HOST: '0.0.0.0',
      },
      max_memory_restart: '700M',
    },
    {
      name: 'starchain-voice',
      script: 'server/voice_service.py',
      interpreter: process.env.PYTHON || (fs.existsSync(venv) ? venv : 'python3'),
      max_memory_restart: '1500M',
    },
  ],
};
