"""Local-only certificate for a single address. Signing key exists only in pipes."""
import hashlib
import ipaddress
import os
from pathlib import Path
import re
import secrets
import ssl
import subprocess
import tempfile

RANGES=tuple(ipaddress.IPv4Network(x) for x in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16'))

def interfaces():
    try:
        lines=subprocess.run(['/sbin/ifconfig','-a'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
            timeout=4,env={'LC_ALL':'C'},check=True).stdout.decode('ascii','ignore').splitlines()
    except (OSError,subprocess.SubprocessError):
        return {}
    return parse(lines)

def parse(lines):
    found={}
    name=None
    for line in lines:
        if line and not line[0].isspace():
            name=line.partition(':')[0]
        if not name or not re.fullmatch('en[0-9]+',name):continue
        fields=line.split()
        if len(fields)<4 or fields[0]!='inet' or fields[2]!='netmask':continue
        try:
            ip=ipaddress.IPv4Address(fields[1])
            mask=str(ipaddress.IPv4Address(int(fields[3],16))) if fields[3].startswith('0x') else fields[3]
            subnet=ipaddress.IPv4Network((str(ip),mask),strict=False)
            if any(subnet.subnet_of(r) for r in RANGES) and subnet.prefixlen<=30:
                found[str(ip)]=(name,subnet)
        except ValueError:pass
    return found

def run(folder,*args,secret=b''):
    return subprocess.run(['/usr/bin/openssl',*args],cwd=folder,input=secret,timeout=30,
        env={'PATH':'/usr/bin:/bin','HOME':str(folder)},stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,check=True).stdout

def issue(folder,ip):
    ip=str(ipaddress.IPv4Address(ip))
    serial=secrets.token_hex(8)
    config=f"""[req]
distinguished_name = dn
prompt = no
[dn]
CN = CORTEX Mobile {serial}
[authority]
basicConstraints = critical,CA:true,pathlen:0
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
[phone]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = IP:{ip}
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
"""
    (folder/'cert.cnf').write_text(config,encoding='ascii')
    # One short-lived signing operation. Never save or distribute the CA signing key.
    signing=run(folder,'genrsa','2048')
    run(folder,'req','-new','-x509','-days','366','-sha256','-key','/dev/stdin','-config','cert.cnf',
        '-extensions','authority','-out','public.pem',secret=signing)
    run(folder,'req','-new','-newkey','rsa:2048','-nodes','-keyout','server.key','-config','cert.cnf',
        '-subj','/CN='+ip,'-out','server.csr')
    (folder/'server.key').chmod(0o600)
    run(folder,'x509','-req','-days','365','-sha256','-in','server.csr','-CA','public.pem',
        '-CAkey','/dev/stdin','-set_serial','0x'+secrets.token_hex(16),'-extfile','cert.cnf',
        '-extensions','phone','-out','server.pem',secret=signing)
    del signing
    run(folder,'verify','-CAfile','public.pem','server.pem')

def material(data,ip):
    with tempfile.TemporaryDirectory(dir=data,prefix='.https-') as name:
        tmp=Path(name)
        home=data/'mobile-https'/str(ipaddress.IPv4Address(ip))
        if home.parent.is_symlink() or home.is_symlink():raise ValueError('Dossier HTTPS indisponible.')
        home.mkdir(parents=True,mode=0o700,exist_ok=True)
        if home.stat().st_uid!=os.getuid():raise ValueError('Dossier HTTPS indisponible.')
        home.chmod(0o700)
        files=['server.key','public.pem','server.pem']
        valid=all((home/f).is_file() and not (home/f).is_symlink() for f in files)
        if valid:
            try:run(home,'x509','-in','server.pem','-noout','-checkend','86400')
            except subprocess.CalledProcessError:valid=False
        if not valid:
            issue(tmp,ip)
            for f in files:os.replace(tmp/f,home/f)
        ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.minimum_version=ssl.TLSVersion.TLSv1_2
        ctx.load_cert_chain(home/'server.pem',home/'server.key')
        der=ssl.PEM_cert_to_DER_cert((home/'public.pem').read_text('ascii'))
        digest=hashlib.sha256(der).hexdigest().upper()
        return ctx,der,' '.join(digest[i:i+4] for i in range(0,64,4))
