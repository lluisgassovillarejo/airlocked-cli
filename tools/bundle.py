"""Build stand-alone release archives using only the Python standard library."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / 'package.json').read_text(encoding='utf-8'))
version = manifest['version']
stem = 'airlocked-' + version
dist = root / 'dist'
dist.mkdir(exist_ok=True)
base = 'skills/airlocked-exit/'
skill = ['SKILL.md', 'agents/openai.yaml', 'scripts/airlocked.mjs', 'scripts/probe.mjs', 'scripts/run.mjs', 'scripts/skill.mjs']
npm_files = ['LICENSE', 'README.md', 'SECURITY.md', 'package.json'] + [base + f for f in skill]
source = npm_files + ['package-lock.json', '.github/workflows/ci.yml', '.gitattributes',
                      '.gitignore', 'tools/verify-pack.mjs', 'tools/bundle.py', 'test/cli.test.mjs',
                      'RELEASING.md']


def check(condition, message):
    if not condition:
        raise SystemExit(message)


def contents(name, distribution='github'):
    file = root / name
    check(file.resolve() == file and file.is_file(), 'Expected a regular file: ' + name)
    data = file.read_bytes()
    if name == base + 'scripts/probe.mjs':
        marker = b"const distribution = 'github'"
        check(data.count(marker) == 1, 'Expected one fixed source label')
        return data.replace(marker, b"const distribution = '" + distribution.encode('ascii') + b"'")
    return data


def archive(filename, prefix, files, distribution='github'):
    path = dist / filename
    with zipfile.ZipFile(path, 'w') as z:
        for name, original in sorted(files.items()):
            entry = zipfile.ZipInfo(prefix + '/' + name, date_time=(2026, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = (0o100755 if name.endswith('/airlocked.mjs') else 0o100644) << 16
            z.writestr(entry, contents(original, distribution), compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(path) as z:
        check(z.testzip() is None and len(z.namelist()) == len(files), 'Bad ZIP')
        for name, original in files.items():
            check(z.read(prefix + '/' + name) == contents(original, distribution), 'ZIP mismatch')
    return path


def verify_tar(tar, distribution):
    with tarfile.open(tar, 'r:gz') as package:
        check(sorted(package.getnames()) == sorted('package/' + f for f in npm_files),
              'Unexpected npm contents')
        for name in npm_files:
            member = package.getmember('package/' + name)
            check(member.isfile() and package.extractfile(member).read() == contents(name, distribution),
                  'Tarball mismatch: ' + name)


tar = root / (stem + '.tgz')
verify_tar(tar, 'github')
# Use a separate staging directory. Never modify the checkout or infer the
# channel from an installation path, shell, username or package manager.
registry = dist / 'npm'
registry.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as folder:
    for name in npm_files:
        dest = Path(folder) / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(contents(name, 'npm'))
    subprocess.run([os.environ['npm_node_execpath'], os.environ['npm_execpath'],
                    'pack', '--offline', '--ignore-scripts', '--pack-destination', str(registry)],
                   cwd=folder, check=True)
verify_tar(registry / tar.name, 'npm')

files = [
    Path(shutil.copyfile(tar, dist / tar.name)),
    archive('airlocked-cli-' + version + '.zip', 'airlocked-cli', {n: n for n in source}),
    archive('airlocked-exit-' + version + '.zip', 'airlocked-exit',
            {**{n: base + n for n in skill}, 'LICENSE': 'LICENSE'}, 'skill'),
]
checksums = ''.join(hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.name + '\n' for p in files)
(dist / 'SHA256SUMS').write_bytes(checksums.encode('ascii'))
print(checksums, end='')
