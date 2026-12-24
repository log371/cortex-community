"""Local full-text index derived entirely from the canonical memory JSON."""

import re
import sqlite3
import unicodedata

FIELDS = ('title', 'body', 'source', 'next', 'type', 'domain', 'state')
INDEX_VERSION = 1


def normalize(text):
    return ''.join(char for char in unicodedata.normalize('NFD', text.casefold())
                   if unicodedata.category(char) != 'Mn')


def tokens(text):
    return re.findall(r'[^\W_]+', normalize(text), flags=re.UNICODE)


def ensure(connection, revision, data):
    """Create/backfill the derived index while the caller owns a transaction."""
    connection.execute('''CREATE TABLE IF NOT EXISTS search_entries (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
        source TEXT NOT NULL, next TEXT NOT NULL, type TEXT NOT NULL,
        domain TEXT NOT NULL, state TEXT NOT NULL, normalized TEXT NOT NULL,
        title_normalized TEXT NOT NULL, position INTEGER NOT NULL)''')
    connection.execute('''CREATE TABLE IF NOT EXISTS search_meta (
        id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL,
        version INTEGER NOT NULL, engine TEXT NOT NULL)''')
    engine = 'fts5'
    try:
        connection.execute('''CREATE VIRTUAL TABLE IF NOT EXISTS search_fts
            USING fts5(id UNINDEXED, title, body, source, next, type, domain, state,
                      tokenize='unicode61 remove_diacritics 2')''')
    except sqlite3.OperationalError as error:
        if 'no such module: fts5' not in str(error).lower():
            raise
        engine = 'fallback'
    previous = connection.execute(
        'SELECT revision, version, engine FROM search_meta WHERE id=1').fetchone()
    if previous != (revision, INDEX_VERSION, engine):
        rebuild(connection, revision, data, engine)
    return engine


def rebuild(connection, revision, data, engine):
    entries = (data or {}).get('entries', [])
    connection.execute('DELETE FROM search_entries')
    rows = []
    for position, entry in enumerate(entries):
        values = [entry[field] for field in FIELDS]
        rows.append((entry['id'], *values,
                     ' ' + ' '.join(tokens(' '.join(values))) + ' ',
                     ' ' + ' '.join(tokens(entry['title'])) + ' ', position))
    connection.executemany('INSERT INTO search_entries VALUES (?,?,?,?,?,?,?,?,?,?,?)', rows)
    if engine == 'fts5':
        connection.execute('DELETE FROM search_fts')
        connection.executemany('INSERT INTO search_fts VALUES (?,?,?,?,?,?,?,?)',
                               [(entry['id'], *(entry[field] for field in FIELDS))
                                for entry in entries])
    connection.execute('INSERT OR REPLACE INTO search_meta VALUES (1,?,?,?)',
                       (revision, INDEX_VERSION, engine))


def excerpt(entry, terms, length=240):
    """Plain text only: callers must escape before displaying in HTML."""
    text = ' '.join(entry['body'].split())
    hit = -1
    for field in ('body', 'source', 'next', 'title'):
        candidate = ' '.join(entry[field].split())
        normalized = normalize(candidate)
        positions = [normalized.find(term) for term in terms if term in normalized]
        if positions:
            text = candidate
            hit = min(positions)
            break
    start = max(0, hit - 65) if hit >= 0 else 0
    end = min(len(text), start + length)
    return ('…' if start else '') + text[start:end] + ('…' if end < len(text) else '')


def query(connection, revision, data, query_text='', filters=None, limit=50, offset=0):
    if not isinstance(query_text, str) or len(query_text) > 500:
        raise ValueError('Recherche limitée à 500 caractères')
    terms = list(dict.fromkeys(tokens(query_text)))
    if len(terms) > 20:
        raise ValueError('Recherche limitée à 20 mots')
    if isinstance(limit, bool) or isinstance(offset, bool) or not 1 <= limit <= 100 or not 0 <= offset <= 10000:
        raise ValueError('Pagination invalide')
    engine = ensure(connection, revision, data)
    response = {'query': query_text, 'total': 0, 'results': [],
                'revision': revision, 'engine': engine}
    if query_text.strip() and not terms:
        return response
    conditions, parameters = [], []
    for field, value in (filters or {}).items():
        if field not in ('type', 'domain', 'state'):
            raise ValueError('Filtre inconnu')
        if value:
            conditions.append('e.' + field + ' = ?')
            parameters.append(value)
    source = 'search_entries AS e'
    order = 'e.position DESC'
    if terms and engine == 'fts5':
        source += ' JOIN search_fts ON search_fts.id = e.id'
        conditions.append('search_fts MATCH ?')
        # Every token is quoted and generated from natural-language characters;
        # FTS operators in user input can never become executable syntax.
        parameters.append(' AND '.join('"' + term + '"*' for term in terms))
        order = 'bm25(search_fts, 0, 8, 1, 2, 1, 1, 1, 1), e.position DESC'
    elif terms:
        for term in terms:
            conditions.append('e.normalized LIKE ?')
            parameters.append('% ' + term + '%')
        # Preserve a useful title preference without an optional SQLite module.
        score = ' + '.join('CASE WHEN e.title_normalized LIKE ? THEN 1 ELSE 0 END'
                           for _ in terms)
        order = '(' + score + ') DESC, e.position DESC'
    where = ' WHERE ' + ' AND '.join(conditions) if conditions else ''
    response['total'] = connection.execute(
        'SELECT count(*) FROM ' + source + where, parameters).fetchone()[0]
    selection_parameters = list(parameters)
    if terms and engine == 'fallback':
        selection_parameters.extend('% ' + term + '%' for term in terms)
    selection_parameters.extend((limit, offset))
    cursor = connection.execute(
        'SELECT e.id,e.title,e.body,e.source,e.next FROM ' + source + where +
        ' ORDER BY ' + order + ' LIMIT ? OFFSET ?', selection_parameters)
    for row in cursor:
        entry = dict(zip(('id', 'title', 'body', 'source', 'next'), row))
        response['results'].append({'id': entry['id'], 'excerpt': excerpt(entry, terms)})
    return response
