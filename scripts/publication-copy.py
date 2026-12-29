"""Create an isolated, privacy-safe main without rewriting the source repository.

Only author/committer headers are replaced. Length-prefixed messages and blobs
are copied byte for byte. No remote is configured and this script never pushes.
"""
import argparse
import json
import pathlib
import re
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument('--source', required=True)
parser.add_argument('--destination', required=True)
parser.add_argument('--account', required=True)
parser.add_argument('--noreply', required=True)
parser.add_argument('--report', required=True)
args = parser.parse_args()
source = pathlib.Path(args.source).resolve()
destination = pathlib.Path(args.destination).resolve()
publication_root = pathlib.Path('C:/Claudework/mylife_배포사본').resolve()
if destination.parent != publication_root:
    raise SystemExit('Use a new unique direct child of C:/Claudework/mylife_배포사본; preserve existing copies.')
if destination == source or source in destination.parents or pathlib.Path.home() == destination or pathlib.Path.home() in destination.parents:
    raise SystemExit('Use a new destination outside the source and home directories.')
if destination.exists():
    raise SystemExit('Destination already exists; preserve it and choose a new path.')
if not re.fullmatch(r'\d+\+' + re.escape(args.account) + r'@users\.noreply\.github\.com', args.noreply):
    raise SystemExit('Expected an API-verified numeric-id+login GitHub noreply address.')

def git(path, *argv, data=None):
    return subprocess.check_output(['git', '-C', str(path), *argv], input=data, stderr=subprocess.PIPE)

git(source, 'diff', '--quiet')
git(source, 'diff', '--cached', '--quiet')
before = git(source, 'for-each-ref', '--format=%(refname) %(objectname)')
stream = git(source, 'fast-export', '--signed-commits=abort', '--signed-tags=abort', 'refs/heads/main')
result = bytearray()
offset = 0
replaced = 0
while offset < len(stream):
    end = stream.index(b'\n', offset) + 1
    line = stream[offset:end]
    offset = end
    if line.startswith(b'data '):
        length = int(line[5:].strip())
        result.extend(line)
        result.extend(stream[offset:offset + length])
        offset += length
        continue
    if line.startswith((b'author ', b'committer ')):
        match = re.fullmatch(rb'(author|committer) .* <[^>]*>( -?\d+ [+-]\d{4})\n', line)
        if not match:
            raise SystemExit('Unexpected identity header; refusing to import.')
        line = match[1] + b' ' + args.account.encode() + b' <' + args.noreply.encode() + b'>' + match[2] + b'\n'
        replaced += 1
    result.extend(line)
destination.mkdir(parents=True)
git(destination, 'init', '-b', 'main')
git(destination, 'config', '--local', 'user.name', args.account)
git(destination, 'config', '--local', 'user.email', args.noreply)
git(destination, 'fast-import', '--quiet', data=bytes(result))
git(destination, 'checkout', '-f', 'main')
old = git(source, 'rev-list', '--reverse', '--topo-order', 'main').decode().splitlines()
new = git(destination, 'rev-list', '--reverse', '--topo-order', 'main').decode().splitlines()
if len(old) != len(new):
    raise SystemExit('Commit count changed; do not publish.')
mapping = dict(zip(old, new))
for original, public in mapping.items():
    a = git(source, 'cat-file', 'commit', original)
    b = git(destination, 'cat-file', 'commit', public)
    ah, am = a.split(b'\n\n', 1)
    bh, bm = b.split(b'\n\n', 1)
    if am != bm or ah.splitlines()[0] != bh.splitlines()[0]:
        raise SystemExit('Tree or commit message changed; do not publish.')
    old_parents = [line.split()[1].decode() for line in ah.splitlines() if line.startswith(b'parent ')]
    new_parents = [line.split()[1].decode() for line in bh.splitlines() if line.startswith(b'parent ')]
    if [mapping[parent] for parent in old_parents] != new_parents:
        raise SystemExit('Parent order changed; do not publish.')
if git(source, 'for-each-ref', '--format=%(refname) %(objectname)') != before:
    raise SystemExit('Source refs changed; investigate before proceeding.')
refs = git(destination, 'for-each-ref', '--format=%(refname)').decode().splitlines()
if refs != ['refs/heads/main']:
    raise SystemExit('Unexpected public refs; do not publish.')
report = {'sourceHead': old[-1], 'publicHead': new[-1], 'commits': len(old), 'identityHeadersReplaced': replaced, 'sourceRefsUnchanged': True, 'treesMessagesAndParentOrderPreserved': True, 'publicRefs': refs, 'mapping': mapping}
pathlib.Path(args.report).write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k != 'mapping'}, indent=2))
