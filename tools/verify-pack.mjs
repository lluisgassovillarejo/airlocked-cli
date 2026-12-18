import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const cwd = mkdtempSync(join(tmpdir(), 'airlocked pack '))
const npm = (args, dir = cwd) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      npm_config_offline: 'true',
      npm_config_audit: 'false',
      npm_config_fund: 'false',
      npm_config_update_notifier: 'false',
    },
    timeout: 90000,
  })
try {
  const [pack] = JSON.parse(
    npm(['pack', '--ignore-scripts', '--json', '--pack-destination', cwd], process.cwd()),
  )
  const allowed = [
    'package.json',
    'README.md',
    'LICENSE',
    'SECURITY.md',
    'skills/airlocked-exit/SKILL.md',
    'skills/airlocked-exit/agents/openai.yaml',
    'skills/airlocked-exit/scripts/airlocked.mjs',
    'skills/airlocked-exit/scripts/probe.mjs',
    'skills/airlocked-exit/scripts/run.mjs',
    'skills/airlocked-exit/scripts/skill.mjs',
  ]
  assert.deepEqual(pack.files.map((f) => f.path).sort(), allowed.sort())
  assert.equal(pack.bundled.length, 0)
  assert.ok(!pkg.dependencies && !pkg.optionalDependencies && !pkg.peerDependencies)
  writeFileSync(
    join(cwd, 'package.json'),
    JSON.stringify({
      name: 'offline-consumer',
      private: true,
      scripts: { smoke: 'airlocked --version && airlocked guide --json' },
    }),
  )
  npm(['install', '--no-save', '--ignore-scripts', join(cwd, pack.filename)])
  const output = npm(['run', '--silent', 'smoke']).trim().split(/\r?\n/)
  assert.equal(output[0], pkg.version)
  assert.equal(JSON.parse(output[1]).links.length, 3)
  for (const file of allowed.filter((p) => p.startsWith('skills/'))) {
    assert.deepEqual(readFileSync(join(cwd, 'node_modules', pkg.name, file)), readFileSync(file))
  }
  console.log('Verified npm file list, offline installation, binary and embedded skill.')
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
