"""Read-only history/source/build audit. Never print matched secret values."""
import argparse
import json
import os
import pathlib
import re
import subprocess
from publication_review import is_reviewed_png_match

parser=argparse.ArgumentParser()
parser.add_argument('--repo',default='.')
parser.add_argument('--build-dir',default='dist')
parser.add_argument('--output',required=True)
parser.add_argument('--require-public-identities',action='store_true')
parser.add_argument('--allow-configured-google-client-id',action='store_true')
args=parser.parse_args()
repo=pathlib.Path(args.repo).resolve()
def git(*argv):
    return subprocess.check_output(['git','-C',str(repo),*argv])
patterns={
    'github-token':rb'(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})',
    'google-access-token':rb'ya29\.[A-Za-z0-9_-]{15,}',
    'google-api-key':rb'AIza[A-Za-z0-9_-]{25,}',
    'google-oauth-client-id':rb'\d{6,}-[a-z0-9-]{8,}\.apps\.googleusercontent\.com',
    'google-oauth-client-secret':rb'GOCSPX-[A-Za-z0-9_-]{20,}',
    'google-oauth-client-secret-json':rb'(?i)"client_secret"\s*:\s*"(?:[^"\\]|\\.)+"',
    'google-refresh-token':rb'(?<![A-Za-z0-9_])1//[A-Za-z0-9_-]{20,}',
    'private-key':rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
    'aws-access-key':rb'(?:AKIA|ASIA)[A-Z0-9]{16}',
    'korean-mobile-number':rb'(?<!\d)01[016789][- ]\d{3,4}[- ]\d{4}(?!\d)',
}
email=rb'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'
approved_client_id=os.environ.get('VITE_GOOGLE_CLIENT_ID','').strip().encode()
if args.allow_configured_google_client_id and not re.fullmatch(patterns['google-oauth-client-id'],approved_client_id):
    raise SystemExit('Configured VITE_GOOGLE_CLIENT_ID is missing or malformed; value withheld.')
findings=[]
reviewed=[]
approved_build_occurrences=[]
reviewed_png_occurrences=[]
def scan(data,scope,path):
    for label,pattern in patterns.items():
        matches=re.findall(pattern,data)
        if label=='google-oauth-client-id' and scope=='build-file' and args.allow_configured_google_client_id:
            allowed=sum(value==approved_client_id for value in matches)
            if allowed:approved_build_occurrences.append({'path':path,'count':allowed})
            matches=[value for value in matches if value!=approved_client_id]
        count=len(matches)
        if count:findings.append({'scope':scope,'path':path,'category':label,'count':count})
    for match in re.finditer(email,data):
        if is_reviewed_png_match(data,path,'email-value',match.start(),match.end()):
            reviewed_png_occurrences.append({'scope':scope,'path':path,'category':'reviewed-compressed-png-email-false-positive','span':[match.start(),match.end()]})
            continue
        value=match.group()
        if value.endswith(b'@users.noreply.github.com'):continue
        prefix=data[max(0,match.start()-160):match.start()]
        if path=='package-lock.json' and value.endswith(b'@izs.me') and b'by contacting ' in prefix:
            reviewed.append({'scope':scope,'path':path,'category':'public-third-party-npm-deprecation-contact'})
        else:findings.append({'scope':scope,'path':path,'category':'email-value','value':'[REDACTED]'})

objects={}
for line in git('rev-list','--objects','--all').decode().splitlines():
    parts=line.split(' ',1);objects[parts[0]]=parts[1] if len(parts)>1 else '(metadata)'
batch=subprocess.check_output(['git','-C',str(repo),'cat-file','--batch'],input=('\n'.join(objects)+'\n').encode())
offset=0;blobs=0;commits=0
while offset<len(batch):
    end=batch.index(b'\n',offset);oid,kind,size=batch[offset:end].decode().split();size=int(size)
    data=batch[end+1:end+1+size];offset=end+size+2
    if kind=='blob':
        blobs+=1;scan(data,'history-blob',objects[oid])
    elif kind=='commit':
        commits+=1;header,message=data.split(b'\n\n',1);scan(message,'commit-message',oid)
        if args.require_public_identities:
            for line in header.splitlines():
                if line.startswith((b'author ',b'committer ')) and not re.fullmatch(rb'(?:author|committer) Starlight00-debug <279907018\+Starlight00-debug@users\.noreply\.github\.com> -?\d+ [+-]\d{4}',line):
                    findings.append({'scope':'commit-metadata','path':oid,'category':'unexpected-identity','value':'[REDACTED]'})
    elif kind=='tag':scan(data,'tag-object',oid)
tracked=0
for name in filter(None,git('ls-files','-z').decode().split('\0')):
    path=repo/name
    if path.is_file():tracked+=1;scan(path.read_bytes(),'tracked-file',name)
build=0
for path in (repo/args.build_dir).rglob('*'):
    if path.is_file():build+=1;scan(path.read_bytes(),'build-file',str(path.relative_to(repo)))
result={'head':git('rev-parse','HEAD').decode().strip(),'commitsScanned':commits,'historyBlobsScanned':blobs,'trackedFilesScanned':tracked,'buildFilesScanned':build,'findings':findings,'reviewedPublicDependencyContacts':len(reviewed),'reviewedPngFalsePositives':reviewed_png_occurrences,'approvedBuildClientIdOccurrences':sum(item['count'] for item in approved_build_occurrences),'passed':not findings,'limitations':['Pattern matching is not proof that every possible secret is absent.','Generated example screenshots and source fixtures were reviewed separately.','Configured public client ID exception is exact-match and build-file-only; the value is never reported.']}
pathlib.Path(args.output).write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(result,ensure_ascii=False,indent=2))
raise SystemExit(1 if findings else 0)
