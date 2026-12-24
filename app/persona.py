"""User-reviewed profile cards. Suggestions live outside the indexed notes.

No key in a v1 vault means an initial suggestion is available. An empty list
records the user's decision to keep no cards. Neither grants model access.
"""
import re


_FIELDS = frozenset(("id", "label", "text", "origin"))
_ORIGINS = frozenset(("chat", "base", "manual"))
_ID = re.compile(r"[A-Za-z0-9-]{1,64}")
_SURROGATE = re.compile(r"[\ud800-\udfff]")
_MAX_CARDS = 30
_MAX_CHOSEN = 5
_MAX_CONTEXT = 2400

_SUGGESTIONS = ()

def seed():
    """Return fresh, editable suggestions. Never consulted by select()."""
    return [dict(id=key, label=label, text=text, origin=origin)
            for key, label, text, origin in _SUGGESTIONS]


def _content(value, limit):
    # Reject isolated surrogate code points, which cannot be encoded as UTF-8.
    return (isinstance(value, str) and 1 <= len(value) <= limit and value.strip()
            and not _SURROGATE.search(value))


def validate(profile):
    """Validate a saved list and preserve order and original Unicode content."""
    if not isinstance(profile, list) or len(profile) > _MAX_CARDS:
        raise ValueError("Le profil doit contenir au maximum 30 fiches.")
    seen = set()
    result = []
    for card in profile:
        if not isinstance(card, dict) or card.keys() != _FIELDS:
            raise ValueError("Structure de fiche de profil invalide.")
        key = card["id"]
        if not isinstance(key, str) or not _ID.fullmatch(key) or key in seen:
            raise ValueError("Identifiant de fiche invalide ou en double.")
        if not isinstance(card["origin"], str) or card["origin"] not in _ORIGINS:
            raise ValueError("Origine de fiche inconnue.")
        if not _content(card["label"], 70) or not _content(card["text"], 900):
            raise ValueError("Libellé ou texte vide ou trop long. Limites de 70 et 900 caractères.")
        seen.add(key)
        result.append(card.copy())
    return result


def select(data, ids):
    """Build the minimum one-request context from saved cards, in request order."""
    if not isinstance(ids, list) or len(ids) > _MAX_CHOSEN:
        raise ValueError("Sélectionne au maximum 5 fiches de profil.")
    if not ids:
        return []
    if not isinstance(data, dict) or "profile" not in data:
        raise ValueError("Enregistre le profil avant de sélectionner des fiches.")
    available = {card["id"]: card for card in validate(data["profile"])}
    result = []
    total = 0
    for key in ids:
        if not isinstance(key, str) or key not in available:
            raise ValueError("Sélection de profil invalide, en double ou obsolète.")
        card = available.pop(key)
        total += len(card["label"]) + len(card["text"])
        if total > _MAX_CONTEXT:
            raise ValueError("Le contexte personnel dépasse 2 400 caractères, libellés compris.")
        result.append({"label": card["label"], "text": card["text"]})
    return result
