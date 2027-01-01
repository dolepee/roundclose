"""Rebuild the pinned RoundClose contract in an offline Linux container.

This checker reads a source tree, a public code observation, a Cargo registry
cache and a target library directory. It never opens a network endpoint.
"""
from pathlib import Path
import argparse
import base64
import hashlib
import json
import os
import re
import struct
import subprocess
import tempfile
import tomllib

HERE = Path(__file__).resolve().parent
EXPECTED = '23d4792c37fa1acb724dade5abbd3bee5fb87073565ab94a69d80144fe9f6dd2'
PINS = 'eb0bf33169d6af32dcb245cbe2a6d42c25f27faa9b8a5bab44299e31b59780a4'
PATH_HASH = '00d7eb2ed673ab752e94ec97b9d4c40611d6ae30d9f16ad7f84834d9b13495fe'
IMAGE = 'rust@sha256:4732ca96fd086cb9be682050c3f0176288eebaac2b80aa2bcefccfaf198e1950'
TC = '/usr/local/rustup/toolchains/1.96.0-x86_64-unknown-linux-gnu'
STD = 'lib/rustlib/wasm32v1-none'
INDEX = 'index.crates.io-1949cf8c6b5b557f'


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read(file, digest=None):
    require(file.is_file() and not file.is_symlink(), 'Expected a local regular file: ' + file.name)
    data = file.read_bytes()
    if digest:
        require(sha(data) == digest, 'Digest mismatch: ' + file.name)
    return data


def reference(file):
    require(file.stat().st_size <= 2_000_000, 'Provide only the code entry or original module')
    raw = read(file)
    if raw.startswith(b'\x00asm'):
        code = raw
    else:
        entries = json.loads(raw)['result']['entries']
        require(len(entries) == 1, 'Supply a saved single-code RPC response')
        key = base64.b64decode(entries[0]['key'], validate=True)
        body = base64.b64decode(entries[0]['xdr'], validate=True)
        require(key == struct.pack('>I', 7) + bytes.fromhex(EXPECTED), 'Different code key')
        require(body[:4] == key[:4] and body[4:8] in (bytes(4), struct.pack('>I', 1)),
                'Unsupported entry or extension')
        offset = 8 if body[4:8] == bytes(4) else 56
        require(body[offset:offset+32] == key[4:], 'Inconsistent code hash')
        size = struct.unpack_from('>I', body, offset+32)[0]
        code = body[offset+36:offset+36+size]
        require(body[offset+36+size:] == bytes((-size) % 4), 'Unexpected code padding')
    require(len(code) == 26671 and sha(code) == EXPECTED, 'Different reference artifact')
    prefixes = set(re.findall(rb'(/[a-zA-Z0-9/._-]{10,})/registry/src/index\.crates\.io-1949cf8c6b5b557f/soroban-sdk-25\.1\.0/', code))
    require(len(prefixes) == 1, 'Ambiguous Cargo prefix')
    prefix = prefixes.pop()
    require(len(prefix) == 65 and sha(prefix) == PATH_HASH, 'Wrong compiler prefix')
    return code, prefix


def sparse(name):
    n = name.lower()
    if len(n) < 3:
        return str(len(n)) + '/' + n
    if len(n) == 3:
        return '3/' + n[0] + '/' + n
    return n[:2] + '/' + n[2:4] + '/' + n


def stage(args, path, prefix):
    pins = json.loads(read(args.source/'CONTRACT-BUILD-PINS.json', PINS))
    require(pins['expectedWasmSha256'] == EXPECTED, 'Incorrect contract')
    manifest = {}

    def put(k, data):
        require(not Path(k).is_absolute() and '..' not in Path(k).parts, 'Invalid output path')
        dest = path/k
        dest.parent.mkdir(parents=True, exist_ok=True)
        require(not dest.exists(), 'Duplicate input')
        dest.write_bytes(data)
        dest.chmod(0o644)
        manifest[k] = sha(data)

    for k, h in pins['sourceInputs'].items():
        data = read(args.source/k, h)
        if k in ['baseline/src/lib.rs', 'baseline/src/math.rs', 'baseline/Cargo.toml', 'baseline/Cargo.lock']:
            put(k, data)
    require(len(manifest) == 4 and len(pins['sourceInputs']) == 11, 'Wrong input list')
    locked = tomllib.loads((path/'baseline/Cargo.lock').read_text())['package']
    registry = args.cargo_home/'registry'
    put('registry/index/'+INDEX+'/config.json',
        b'{"dl":"https://static.crates.io/crates","api":"https://crates.io"}\n')
    for pkg in locked:
        if 'source' not in pkg:
            continue
        require(pkg['source'] == 'registry+https://github.com/rust-lang/crates.io-index', 'Unpinned source')
        n = pkg['name']
        crate = n+'-'+pkg['version']+'.crate'
        put('registry/cache/'+INDEX+'/'+crate, read(registry/'cache'/INDEX/crate, pkg['checksum']))
        row = 'index/'+INDEX+'/.cache/'+sparse(n)
        if 'registry/'+row not in manifest:
            put('registry/'+row, read(registry/row))
    require(sum(k.endswith('.crate') for k in manifest) == 202, 'Expected 202 locked archives')
    tools = read(HERE/'rust-inputs.txt', '44fe4085d64c5a45fc01229bddbe79cd0d5e9febd04ffeb169e03f8aa1362cb5').decode().splitlines()
    host = []
    for line in tools:
        digest, name = line.split('  ', 1)
        if name.startswith(STD+'/lib/'):
            put(name, read(args.target_lib/Path(name).name, digest))
        else:
            host.append(line)
    require(len(host) == 7 and len(tools) == 13, 'Rust release pins')
    put('host-inputs.txt', ('\n'.join(host)+'\n').encode())
    put('compiler-path.txt', prefix+b'\n')
    put('SHA256SUMS', ''.join(h+'  '+f+'\n' for f, h in sorted(manifest.items())).encode())
    require(all(not p.name.endswith('.wasm') for p in path.rglob('*')), 'Precompiled module in inputs')
    for p in [path, *path.rglob('*')]:
        if p.is_dir():
            p.chmod(0o755)
    return manifest


def build(args):
    module, prefix = reference(args.reference)
    read(HERE/'linux-build.sh', '2eb2f5b732aea0f0816d92996197ae37ef8b74529038257b13496edd3ff35d4a')
    with tempfile.TemporaryDirectory(dir=args.scratch) as work:
        inputs = (Path(work)/'inputs').resolve()
        manifest = stage(args, inputs, prefix)
        print('Matched 11 checkout pins. Staged the four contract sources, 202 locked archives and the pinned build inputs.', flush=True)
        if not args.output:
            return
        require(not os.environ.get('DOCKER_HOST'), 'Choose a local Docker context')
        docker = ['docker'] + (['--context', args.context] if args.context else [])
        address = subprocess.check_output(docker+['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], text=True).strip()
        require(address.startswith('unix://'), 'Requires a local Docker engine')
        args.output.mkdir(mode=0o700, exist_ok=False)

        def mount(src, target):
            require(',' not in str(src), 'Use directories without commas')
            return ['--mount', 'type=bind,src='+str(src)+',dst='+target+',readonly']

        command = [*docker, 'run', '--rm', '--platform', 'linux/amd64', '--pull=never',
                   '--network=none', '--read-only', '--user', '65534:65534',
                   '--cap-drop=ALL', '--security-opt=no-new-privileges', '--pids-limit', '320',
                   '--tmpfs', '/work:rw,nosuid,nodev,exec,size=2000m,mode=1777',
                   '--tmpfs', '/tmp:rw,nosuid,nodev,exec,mode=1777', '--ulimit', 'stack=-1:-1',
                   *mount(inputs, '/inputs'), *mount(inputs/STD, TC+'/'+STD),
                   *mount(HERE/'linux-build.sh', '/runner'), IMAGE, 'sh', '/runner', 'A']
        with (args.output/'build.log').open('xb') as log:
            result = subprocess.run(command, stdout=subprocess.PIPE, stderr=log, check=True)
        log = read(args.output/'build.log').decode()
        require(log.count(': OK\n') == 7 and EXPECTED+'  /work/rebuild-A/target/wasm32v1-none/release/roundclose_bounded.wasm' in log, 'Unexpected tool or output')
        require(result.stdout == module, 'Fresh bytes do not match the reference')
        require(all(sha(read(inputs/k)) == h for k, h in manifest.items()), 'Inputs changed')
        (args.output/'roundclose_bounded.wasm').write_bytes(result.stdout)
        report = dict(bytes=len(result.stdout), sha256=sha(result.stdout), sameBytes=True,
                      compilerImage=IMAGE, checkoutFiles=11, contractFiles=4, lockedArchives=202,
                      offlineBuild=True, referenceMounted=False, buildInputs=manifest['SHA256SUMS'],
                      historicalBuilderAttested=False, chainInclusionProven=False)
        (args.output/'result.json').write_text(json.dumps(report, indent=2)+'\n')
        print(json.dumps(report, indent=2))


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path.cwd())
    parser.add_argument('--reference', type=Path, required=True, help='Recorded public contract WASM or its single-entry getLedgerEntries JSON response')
    parser.add_argument('--cargo-home', type=Path, default=Path.home()/'.cargo')
    parser.add_argument('--target-lib', type=Path, required=True, help='Rust 1.96.0 wasm32v1-none target lib directory')
    parser.add_argument('--scratch', type=Path, default=Path.cwd(), help='Docker-accessible temporary parent')
    parser.add_argument('--context', help='Local Docker context')
    parser.add_argument('--output', type=Path, help='New output directory. Omit to check only the inputs')
    build(parser.parse_args())
