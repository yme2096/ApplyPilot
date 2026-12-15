// No builds, services, Docker volumes, cloud credentials or provider calls required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { createHostResourceGate } from '../../frontend/e2e/host-resource-gate.mjs';

const cwd = import.meta.dirname;
const shell = process.platform === 'win32'
  ? join(process.env.ProgramFiles, 'Git', 'bin', 'sh.exe') : '/bin/sh';
const run = (program, args, opts) => execFileSync(program, args, {
  cwd, encoding: 'utf8', timeout: 15000, ...opts
});

function render(ai) {
  const args = ['compose', '-p', 'applypilot-cloud-synthetic', '-f', 'compose.yaml'];
  if (ai) args.push('-f', 'compose.ai.yaml');
  const output = run('docker', [...args, 'config', '--format', 'json'], {
    env: {
      ...process.env, COMPOSE_DISABLE_ENV_FILE: '1', GEMINI_ENABLED: 'true',
      GEMINI_API_KEY: 'must-not-inherit', POSTGRES_PASSWORD: 'must-not-inherit',
      JWT_SECRET: 'must-not-inherit', DATABASE_URL: 'must-not-inherit',
      APP_AGENT_SYNTHETIC_ONLY: 'false', AP_BROWSER_EXECUTOR_TOKEN: 'must-not-inherit',
      APP_EXTENSION_ORIGIN: 'must-not-inherit', AP_CLOUD_EXTENSION_ORIGIN: ''
    }
  });
  assert.ok(!output.includes('must-not-inherit'), 'inherited local secrets or endpoints');
  return JSON.parse(output);
}

for (const ai of [false, true]) {
  test(`resolved ${ai ? 'isolated Ollama' : 'deterministic'} stack preserves the private boundary`, () => {
    const { name, networks, services, secrets } = render(ai);
    assert.equal(name, 'applypilot-cloud-synthetic');
    const entries = Object.entries(services);
    const ports = entries.flatMap(([svc, s]) => (s.ports ?? []).map(p => [svc, p.host_ip, p.published, p.target]));
    assert.deepEqual(ports, [['web', '127.0.0.1', '15174', 80]]);
    const limit = entries.reduce((sum, [,s]) => sum + Number(s.mem_limit), 0);
    assert.ok(limit <= 8 * 1024 ** 3, 'leave headroom for OS, cache and Docker');
    for (const [svc, s] of entries) {
      assert.equal(s.restart, 'unless-stopped');
      assert.ok(!s.privileged && !s.network_mode && !s.env_file);
      if (!['web', 'api'].includes(svc)) {
        for (const net of Object.keys(s.networks)) assert.equal(networks[net].internal, true, svc);
      }
    }
    const api = services.api;
    for (const svc of ['document-worker', 'browser-executor', 'redis', 'postgres', ...(ai ? ['ollama'] : [])]) {
      assert.ok(Object.keys(services[svc].networks).some(net => net in api.networks), svc);
    }
    assert.deepEqual(Object.keys(services['browser-executor'].networks), ['fixtures']);
    assert.equal(services.web.build.args.VITE_API_URL, '/api');
    assert.equal(api.environment.DATABASE_URL, 'jdbc:postgresql://postgres:5432/cloud_synthetic');
    assert.equal(api.environment.GEMINI_ENABLED, 'false');
    assert.equal(api.environment.APP_EXTENSION_ORIGIN, '');
    assert.equal(api.environment.APP_AGENT_SYNTHETIC_ONLY, 'true');
    assert.equal(api.environment.APP_AGENT_SCHEDULER_ENABLED, 'true');
    assert.equal(api.environment.APP_AGENT_RUNTIME_MODE, 'OVERNIGHT');
    assert.equal(api.environment.LLM_PROVIDER, ai ? 'ollama' : 'none');
    assert.equal(!!services.ollama, ai);
    if (ai) {
      assert.equal(services.ollama.environment.OLLAMA_NO_CLOUD, '1');
      assert.equal(services.ollama.environment.OLLAMA_NUM_PARALLEL, '1');
      const endpoint = new URL(api.environment.OLLAMA_BASE_URL);
      assert.ok(services.ollama.networks.inference.aliases.includes(endpoint.hostname));
      assert.deepEqual(Object.keys(services.ollama.networks), ['inference']);
    }
    const state = '/srv/applypilot/cloud-synthetic/';
    for (const item of Object.values(secrets)) assert.ok(item.file.startsWith(state + 'secrets/'));
    assert.ok(!api.secrets.some(s => s.source === 'db_admin'));
    const storage = entries.flatMap(([,s]) => s.volumes ?? []);
    assert.equal(storage.length, ai ? 5 : 4);
    for (const mount of storage) {
      assert.equal(mount.type, 'bind');
      assert.ok(mount.source.startsWith(state));
      assert.equal(mount.bind.create_host_path, false);
    }
    assert.equal(services.api.volumes[0].target, api.environment.UPLOAD_DIR);
  });
}

test('VM scripts parse and Linux MemAvailable follows the existing queue thresholds', () => {
  for (const file of ['init-storage.sh', 'vm.sh', 'watch-memory.sh']) run(shell, ['-n', file]);
  const sample = (input, last) => run(shell, ['watch-memory.sh', '--sample', last], {input}).trim();
  let free, previous = 'CRITICAL';
  const reference = createHostResourceGate({readFreeMiB: () => free, publish() {}});
  for (free of [1100, 2303, 2304, 1792, 1791, 1900, 9000]) {
    previous = sample(`MemTotal: 12582912 kB\nMemAvailable: ${free * 1024} kB\n`, previous);
    assert.equal(previous, reference.refresh());
  }
  for (const malformed of ['', 'MemAvailable: NaN kB', 'MemAvailable: 8000000 GB',
    'MemAvailable: 8500000 kB\nMemAvailable: 0 kB']) {
    assert.equal(sample(malformed, 'NORMAL'), 'CRITICAL');
  }
});
