"""Build stand-alone release archives using only the Python standard library."""
import hashlib
import json
from pathlib import Path
import shutil
import tarfile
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


def contents(name):
    file = root / name
    check(file.resolve() == file and file.is_file(), 'Expected a regular file: ' + name)
    return file.read_bytes()


def archive(filename, prefix, files):
    path = dist / filename
    with zipfile.ZipFile(path, 'w') as z:
        for name, original in sorted(files.items()):
            entry = zipfile.ZipInfo(prefix + '/' + name, date_time=(2026, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = (0o100755 if name.endswith('/airlocked.mjs') else 0o100644) << 16
            z.writestr(entry, contents(original), compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(path) as z:
        check(z.testzip() is None and len(z.namelist()) == len(files), 'Bad ZIP')
    return path


tar = root / (stem + '.tgz')
with tarfile.open(tar, 'r:gz') as package:
    check(sorted(package.getnames()) == sorted('package/' + f for f in npm_files),
          'Unexpected npm contents')
    for name in npm_files:
        member = package.getmember('package/' + name)
        check(member.isfile() and package.extractfile(member).read() == contents(name),
              'Tarball mismatch: ' + name)

files = [
    Path(shutil.copyfile(tar, dist / tar.name)),
    archive('airlocked-cli-' + version + '.zip', 'airlocked-cli', {n: n for n in source}),
    archive('airlocked-exit-' + version + '.zip', 'airlocked-exit',
            {**{n: base + n for n in skill}, 'LICENSE': 'LICENSE'}),
]
checksums = ''.join(hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.name + '\n' for p in files)
(dist / 'SHA256SUMS').write_bytes(checksums.encode('ascii'))
print(checksums, end='')
