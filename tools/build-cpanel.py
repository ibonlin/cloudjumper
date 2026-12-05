"""cPanel'e yüklenecek zip'i dist/ altına üretir.

- setup.js içinde USE_DATABASE true yapılır (repodaki kaynak yerel test modunda kalır).
- Tüm dosyalar 644 izniyle eklenir; aksi halde sunucu dosyayı okuyamayıp 403 döner.
- api.config.php pakete girmez, sunucudaki ayar dosyası yükleme sırasında ezilmez.

Kullanım: python tools/build-cpanel.py
"""
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'dist' / 'cloud-jumper-cpanel.zip'
FILES = ['index.html', 'api.php', 'api.config.example.php', '.htaccess']
DIRS = ['assets']


def collect():
    paths = [ROOT / f for f in FILES]
    for d in DIRS:
        paths += sorted(p for p in (ROOT / d).rglob('*') if p.is_file())
    return paths


def content(path):
    data = path.read_bytes()
    if path.name == 'setup.js':
        text = data.decode('utf8')
        if 'USE_DATABASE: false,' not in text:
            raise SystemExit('setup.js içinde "USE_DATABASE: false," bulunamadı')
        data = text.replace('USE_DATABASE: false,', 'USE_DATABASE: true,', 1).encode('utf8')
    return data


def main():
    OUT.parent.mkdir(exist_ok=True)
    stamp = time.localtime()[:6]
    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
        for path in collect():
            info = zipfile.ZipInfo(path.relative_to(ROOT).as_posix(), stamp)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            z.writestr(info, content(path))
            print(' ', info.filename)
    print(f'Hazır: {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
