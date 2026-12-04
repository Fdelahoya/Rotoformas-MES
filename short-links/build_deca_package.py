"""Package the DeCA extension without replacing the current QR configuration."""
from pathlib import Path
import argparse
import zipfile


def build(output):
    source = Path(__file__).resolve().parent
    vendor = source / 'deca/vendor'
    if not (vendor / 'autoload.php').is_file():
        raise SystemExit('Instala primero las dependencias con composer install --working-dir=short-links/deca --no-dev.')
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for name in ('index.php', 'deca/index.php', 'deca/store.php', 'deca/pdf.php'):
            archive.write(source / name, name)
        for file in sorted(vendor.rglob('*')):
            if file.is_file():
                archive.write(file, file.relative_to(source).as_posix())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    build(parser.parse_args().output)
