"""Bounded, local-only text extraction and additive imports (standard library)."""

import base64
import binascii
import copy
import csv
import hashlib
import io
import json
import re
import unicodedata
import uuid
import zipfile
import zlib
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import PurePosixPath
from xml.etree import ElementTree

MAX_FILES = 10
MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_BATCH_BYTES = 10 * 1024 * 1024
MAX_TEXT_CHARS = 100000
MAX_XML_BYTES = 4 * 1024 * 1024
MAX_ZIP_BYTES = 20 * 1024 * 1024
MAX_ENTRIES = 10000
EXTENSIONS = {'.txt', '.md', '.markdown', '.docx', '.csv', '.tsv',
              '.jsonl', '.srt', '.vtt', '.html', '.htm'}
TYPES = {'Vision', 'Projet', 'Hypothèse', 'Connaissance', 'Observation',
         'Décision', 'Question', 'Contradiction', 'Action'}
DOMAINS = {'IA locale', 'Cybersécurité', 'Souveraineté', 'Société', 'Carrière',
           'Créativité', 'Matériel', 'Vie personnelle', 'Transversal'}
WORD = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'


def _text(value):
    if not isinstance(value, str):
        raise ValueError('Contenu textuel requis')
    value = value.replace('\r\n', '\n').replace('\r', '\n').strip()
    if not value:
        raise ValueError('Document vide ou sans texte extractible')
    if len(value) > MAX_TEXT_CHARS:
        raise ValueError('Texte trop long (100 000 caractères maximum)')
    if any(unicodedata.category(c) in {'Cc', 'Cs'} and c not in '\n\t' for c in value):
        raise ValueError('Le document contient des caractères binaires ou invalides')
    return value


def _hash(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def _name(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 255:
        raise ValueError('Nom de fichier invalide (255 caractères maximum)')
    # Display only a basename; never write a user-supplied path to disk.
    name = value.replace('\\', '/').rsplit('/', 1)[-1].strip()
    if not name or name in {'.', '..'} or any(unicodedata.category(c) in {'Cc', 'Cs'} for c in name):
        raise ValueError('Nom de fichier invalide')
    if PurePosixPath(name).suffix.lower() not in EXTENSIONS:
        raise ValueError('Formats acceptés : TXT, Markdown, DOCX, CSV, TSV, JSONL, SRT, VTT et HTML')
    return name


def _title(name, text):
    if PurePosixPath(name).suffix.lower() in {'.md', '.markdown'}:
        for line in text.splitlines():
            heading = re.match(r'^#{1,6}\s+(.+?)\s*#*\s*$', line)
            if heading and heading.group(1).strip():
                return heading.group(1).strip()[:160]
    return PurePosixPath(name).stem[:160] or 'Document importé'


def _decode(raw):
    try:
        if raw.startswith((b'\xff\xfe', b'\xfe\xff')):
            return raw.decode('utf-16')
        return raw.decode('utf-8-sig')
    except UnicodeError as exc:
        raise ValueError('Encodage non reconnu : utilise UTF-8 ou UTF-16 avec BOM') from exc


def _table(source, tsv):
    # Compare the first record under each dialect, respecting quoted separators.
    def width(delimiter):
        try:
            return len(next(csv.reader(io.StringIO(source), delimiter=delimiter, strict=True)))
        except csv.Error:
            return 0

    separator = '\t' if tsv else max(',;\t', key=width)
    reader = csv.reader(io.StringIO(source), delimiter=separator, strict=True)
    try:
        return '\n'.join('\t'.join(row) for row in reader if any(row))
    except csv.Error as exc:
        raise ValueError(f'Tableau invalide vers la ligne {reader.line_num}') from exc


def _jsonl(source):
    records = []
    for number, line in enumerate(source.split('\n'), 1):
        if not line.strip():
            continue
        try:
            record = json.loads(line)
            if not isinstance(record, dict) or not record:
                raise ValueError
            fields = []
            for key, value in record.items():
                if not isinstance(value, str):
                    value = json.dumps(value, ensure_ascii=False, allow_nan=False)
                fields.append(f'{key} : {value}')
            records.append('\n'.join(fields))
        except (ValueError, RecursionError) as exc:
            raise ValueError(f'JSONL invalide à la ligne {number}. Un objet par ligne est attendu.') from exc
        if 'entries' in record and 'version' in record:
            raise ValueError('Pour restaurer une sauvegarde JSON, ouvre les options de sauvegarde.')
    return '\n\n'.join(records)


class _VisibleText(HTMLParser):
    """Collect data tokens only. Never resolve a URL, interpret CSS or run scripts."""

    OMIT = set('head title script style template noscript iframe object svg canvas audio video'.split())
    VOID = set('area base br col embed hr img input link meta param source track wbr'.split())
    BLOCK = set('address article aside blockquote br div dl dt dd figcaption figure footer '
                'h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table tr ul'.split())
    HIDDEN = re.compile(r'(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b', re.I)

    def __init__(self):
        super().__init__()
        self.omitted = []
        self.parts = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if self.omitted:
            if tag == self.omitted[-1] or tag in self.OMIT:
                self.omitted.append(tag)
        elif tag in self.OMIT or 'hidden' in attributes or (
            (attributes.get('aria-hidden') or '').lower() == 'true' or
            self.HIDDEN.search(attributes.get('style') or '')
        ):
            if tag not in self.VOID:
                self.omitted.append(tag)
        elif tag in self.BLOCK:
            self.parts.append('\n')
        elif tag in {'td', 'th'}:
            self.parts.append(' ')

    def handle_endtag(self, tag):
        if self.omitted:
            if tag == self.omitted[-1]:
                self.omitted.pop()
        elif tag in self.BLOCK:
            self.parts.append('\n')

    def handle_data(self, data):
        if not self.omitted:
            self.parts.append(re.sub(r'\s+', ' ', data))


def _html(source):
    parser = _VisibleText()
    try:
        parser.feed(source)
        parser.close()
    except (AssertionError, ValueError) as exc:
        raise ValueError('Balisage HTML non pris en charge') from exc
    return '\n'.join(line.strip() for line in ''.join(parser.parts).split('\n') if line.strip())


_STAMP = r'(?:\d{2,}:)?[0-5]\d:[0-5]\d[.,]\d{3}'
_TIMING = re.compile(rf'^({_STAMP})\s+-->\s+({_STAMP})(?:\s+.*)?$')


def _subtitles(source):
    cues = []
    for block in re.split(r'\n(?:[ \t]*\n)+', source):
        lines = block.split('\n')
        if re.match(r'^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)', lines[0]):
            continue
        # A cue may have a sequence number or an arbitrary WebVTT identifier.
        index = 0 if '-->' in lines[0] else 1
        timing = _TIMING.fullmatch(lines[index].strip()) if len(lines) > index else None
        if not timing:
            raise ValueError('Sous-titres invalides. Vérifie les repères temporels.')
        body = ' '.join(lines[index+1:])
        body = re.sub(rf'<{_STAMP}>', '', body)
        body = re.sub(r'<v(?:\.[^\s>]+)?\s+([^\s<>][^<>]*)>', r'\1 : ', body)
        text = _html(body)
        if text:
            cues.append(f'{timing[1]} --> {timing[2]}\n{text}')
    return '\n\n'.join(cues)


def _extract(raw, extension):
    if extension == '.docx':
        return _docx(raw)
    source = _decode(raw).replace('\r\n', '\n').replace('\r', '\n')
    if '\x00' in source:
        raise ValueError('Le document contient des caractères binaires ou invalides')
    if extension in {'.html', '.htm'}:
        return _text(_html(source))
    if extension in {'.csv', '.tsv'}:
        _text(source)  # Validate without stripping leading or trailing empty columns.
        return _text(_table(source.strip('\n'), extension == '.tsv'))
    source = _text(source)
    if extension == '.jsonl':
        return _text(_jsonl(source))
    if extension in {'.srt', '.vtt'}:
        return _text(_subtitles(source))
    return source


def _paragraph_text(paragraph):
    parts = []

    def visit(element):
        for child in element:
            if child.tag == WORD + 'p':
                continue  # Nested text-box paragraphs are handled separately.
            if child.tag == WORD + 't':
                parts.append(child.text or '')
            elif child.tag == WORD + 'tab':
                parts.append('\t')
            elif child.tag in {WORD + 'br', WORD + 'cr'}:
                parts.append('\n')
            else:
                visit(child)

    visit(paragraph)
    return ''.join(parts)


def _docx(raw):
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            members = archive.infolist()
            if len(members) > 512 or sum(i.file_size for i in members) > MAX_ZIP_BYTES:
                raise ValueError('Archive DOCX trop volumineuse après décompression')
            if any(i.flag_bits & 1 for i in members):
                raise ValueError('Les fichiers DOCX chiffrés ne sont pas pris en charge')
            candidates = [i for i in members if i.filename == 'word/document.xml']
            if len(candidates) != 1:
                raise ValueError('DOCX invalide : contenu principal absent ou ambigu')
            info = candidates[0]
            if info.file_size > MAX_XML_BYTES:
                raise ValueError('Contenu XML du DOCX trop volumineux')
            with archive.open(info) as member:
                xml = member.read(MAX_XML_BYTES + 1)
            if len(xml) > MAX_XML_BYTES:
                raise ValueError('Contenu XML du DOCX trop volumineux')
            # Do not permit DTDs/entities, including UTF-16/32 XML encodings.
            if re.search(br'<!\s*(?:DOCTYPE|ENTITY)\b', xml.replace(b'\x00', b''), re.I):
                raise ValueError('Déclarations XML non prises en charge')
            root = ElementTree.fromstring(xml)
            if root.tag != WORD + 'document':
                raise ValueError('DOCX invalide : document Word attendu')
            body = root.find(WORD + 'body')
            if body is None:
                raise ValueError('DOCX invalide : corps du document absent')
            paragraphs = []
            count = 0
            for paragraph in body.iter(WORD + 'p'):
                text = _paragraph_text(paragraph)
                count += len(text) + 1
                if count > MAX_TEXT_CHARS + 1:
                    raise ValueError('Texte trop long (100 000 caractères maximum)')
                paragraphs.append(text)
            return _text('\n'.join(paragraphs))
    except (zipfile.BadZipFile, ElementTree.ParseError, RuntimeError, zlib.error,
            NotImplementedError, EOFError, RecursionError, LookupError,
            UnicodeError) as exc:
        raise ValueError('Fichier DOCX endommagé ou non pris en charge') from exc


def _known_hashes(memory):
    found = set()
    for entry in (memory or {}).get('entries', []):
        try:
            found.add(_hash(_text(entry.get('body'))))
        except ValueError:
            continue
    return found


def preview(files, current_memory=None):
    """Extract selected files without persisting data or following external links."""
    if not isinstance(files, list) or not 1 <= len(files) <= MAX_FILES:
        raise ValueError('Sélectionne entre 1 et 10 documents')
    result = {'documents': [], 'errors': []}
    known = _known_hashes(current_memory)
    total = 0
    for item in files:
        display_name = item.get('name') if isinstance(item, dict) else None
        if not isinstance(display_name, str):
            display_name = 'Document sans nom'
        display_name = display_name[:255]
        try:
            if not isinstance(item, dict):
                raise ValueError('Document invalide')
            name = _name(item.get('name'))
            encoded = item.get('content_base64')
            if not isinstance(encoded, str):
                raise ValueError('Contenu du fichier absent')
            if len(encoded) > 4 * ((MAX_FILE_BYTES + 2) // 3):
                raise ValueError('Fichier trop volumineux (2 Mio maximum)')
            try:
                raw = base64.b64decode(encoded, validate=True)
            except (binascii.Error, ValueError) as exc:
                raise ValueError('Encodage du fichier invalide') from exc
            if len(raw) > MAX_FILE_BYTES:
                raise ValueError('Fichier trop volumineux (2 Mio maximum)')
            total += len(raw)
            if total > MAX_BATCH_BYTES:
                raise ValueError('Sélection trop volumineuse (10 Mio maximum)')
            text = _extract(raw, PurePosixPath(name).suffix.lower())
            digest = _hash(text)
            result['documents'].append({
                'name': name, 'title': _title(name, text), 'text': text,
                'sha256': digest, 'characters': len(text), 'duplicate': digest in known,
            })
            known.add(digest)
        except (ValueError, OSError) as exc:
            result['errors'].append({'name': display_name, 'error': str(exc)})
    return result


def _wikilinks(batch):
    """Match unambiguous [[filename#section|alias]] only inside this Markdown batch."""
    def key(name):
        return unicodedata.normalize("NFC",name.strip()).casefold()
    names={}
    for name,item in batch:
        for label in (PurePosixPath(name).stem,item['title']):
            names.setdefault(key(label),set()).add(item['id'])
    for _,item in batch:
        fence=None
        for line in item['body'].splitlines():
            if fence:
                if re.fullmatch(r' {0,3}'+fence[0]+'{'+str(len(fence))+r',}\s*',line):
                    fence=None
                continue
            opening=re.match(r' {0,3}(`{3,}|~{3,})',line)
            if opening:
                fence=opening[1]
                continue
            if line.startswith(('    ','\t')):continue
            line=re.sub(r'`+[^`]*`+','',line)
            for match in re.finditer(r'(?<![!\\])\[\[([^\[\]]{1,512})\]\]',line):
                target=match[1].split('|',1)[0].split('#',1)[0].strip()
                if not target or ':' in target or '/' in target or '\\' in target:continue
                target=re.sub(r'\.(?:md|markdown)$','',target,flags=re.I)
                ids=names.get(key(target),set())
                if len(ids)!=1:continue
                other=next(iter(ids))
                if other!=item['id'] and other not in item['links']:
                    item['links'].append(other)


def merge(current_memory, documents, domain='Transversal', type='Connaissance', *, private=False, wikilinks=False):
    """Validate selected preview contents and add distinct documents atomically."""
    if not isinstance(documents, list) or not 1 <= len(documents) <= MAX_FILES:
        raise ValueError('Sélectionne entre 1 et 10 documents')
    if not isinstance(domain, str) or domain not in DOMAINS or not isinstance(type, str) or type not in TYPES:
        raise ValueError('Type ou domaine invalide')
    if not isinstance(private,bool) or not isinstance(wikilinks,bool):
        raise ValueError('Options de confidentialité ou de liens invalides')
    markdown=[]
    memory = copy.deepcopy(current_memory) if current_memory is not None else {'version': 1, 'entries': [], 'focus': []}
    known = _known_hashes(memory)
    imported = skipped = 0
    today = datetime.now(timezone.utc).date().isoformat()
    for document in documents:
        if not isinstance(document, dict):
            raise ValueError('Document invalide')
        name = _name(document.get('name'))
        text = _text(document.get('text'))
        title = document.get('title')
        if not isinstance(title, str) or not title.strip() or len(title) > 160:
            raise ValueError('Titre invalide (1 à 160 caractères)')
        if any(unicodedata.category(c) in {'Cc', 'Cs'} for c in title):
            raise ValueError('Titre invalide')
        # A browser-provided hash is informational; trust only extracted text here.
        digest = _hash(text)
        if digest in known:
            skipped += 1
            continue
        if len(memory['entries']) >= MAX_ENTRIES:
            raise ValueError('La mémoire est limitée à 10 000 entrées')
        memory['entries'].append({
            'id': str(uuid.uuid4()), 'title': title.strip(), 'body': text,
            'type': type, 'domain': domain, 'state': 'À examiner',
            'source': f'Document local : {name}\nSHA-256 : {digest}',
            'next': '', 'links': [], 'created': today, 'updated': today,
        })
        saved=memory['entries'][-1]
        if private:saved['private']=True
        if wikilinks and PurePosixPath(name).suffix.lower() in {'.md','.markdown'}:
            markdown.append((name,saved))
        known.add(digest)
        imported += 1
    if markdown:_wikilinks(markdown)
    return memory, imported, skipped
