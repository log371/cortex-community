"""Build an ad-hoc signed Apple Silicon app in a fresh output directory."""
import hashlib, plistlib, shutil, subprocess, sys, tempfile, zipfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
archive=Path(sys.argv[1]).resolve()
dest=Path(sys.argv[2]).resolve()
with archive.open('rb') as f:
    if hashlib.file_digest(f,'sha256').hexdigest()!='ba979ef013894245262258fc368a307afbadade10bc0107dec4109cfa062e089':
        raise ValueError('Archive Community 2.2.2 inattendue')
dest.mkdir(parents=True,exist_ok=False)
app=dest/'CORTEX Community.app'
contents=app/'Contents'
res=contents/'Resources'
binary=contents/'MacOS'/'CortexCommunity'
binary.parent.mkdir(parents=True)
prefix='CORTEX Community.app/Contents/Resources/'
with zipfile.ZipFile(archive) as z:
    for entry in z.infolist():
        path=entry.filename.removeprefix(prefix)
        if entry.is_dir() or not (path.startswith(('runtime/','llama/')) or path=='Cortex.icns'): continue
        target=res/path
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(z.read(entry))
        target.chmod(0o755 if entry.external_attr>>16 & 0o111 else 0o644)
for name in (root/'scripts/assets.txt').read_text().splitlines():
    src=root/'app'/name
    if not src.resolve().is_relative_to((root/'app').resolve()) or src.is_symlink() or '..' in Path(name).parts or Path(name).is_absolute():
        raise ValueError('Ressource non autorisée')
    target=res/'app'/name
    target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(src,target)
with tempfile.TemporaryDirectory() as cache:
    subprocess.run(['swiftc','-O','-module-cache-path',cache,'-target','arm64-apple-macos14.0',str(root/'mac/main.swift'),'-o',str(binary)],check=True)
(contents/'Info.plist').write_bytes(plistlib.dumps(dict(CFBundleIdentifier='dev.julienl.cortex.community',CFBundleName='CORTEX Community',CFBundleDisplayName='CORTEX Community',CFBundleExecutable=binary.name,CFBundleIconFile='Cortex.icns',CFBundlePackageType='APPL',CFBundleVersion='5',CFBundleShortVersionString='2.2.3',LSMinimumSystemVersion='14.0',NSHighResolutionCapable=True,NSLocalNetworkUsageDescription='Partage facultatif avec un téléphone jumelé.',NSAppTransportSecurity=dict(NSAllowsLocalNetworking=True))))
for args in [['codesign','--force','--sign','-',str(app)],['codesign','--verify','--deep','--strict',str(app)]]:
    subprocess.run(args,check=True)
shutil.copy2(root/'mac/Diagnostic.command',dest)
shutil.copy2(root/'mac/Installation.txt',dest)
print(app)
