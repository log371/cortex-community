# CORTEX Community

**Une mémoire locale pour tes notes, tes documents et tes projets.** CORTEX relie tes idées sur une carte et retrouve les passages utiles dans tes fichiers. Un moteur IA local peut ensuite répondre à partir des extraits que tu choisis.

Interface en français · Bêta 2.2.3 · [AGPL-3.0-only](LICENSE)

## Démarrage rapide

Sur macOS ou Linux avec Python 3.11 ou plus récent et SQLite, depuis un terminal local :

```sh
git clone https://github.com/log371/cortex-community.git
cd cortex-community
sh Lancer.sh
```

Ouvre [127.0.0.1:8782](http://127.0.0.1:8782). Utilise le nom `cortex` et le mot de passe temporaire affiché dans le terminal. Il change à chaque démarrage. Garde-le privé. Quitte le serveur avec Ctrl+C.

La version navigateur utilise la bibliothèque standard Python et les ressources incluses dans le dépôt. Les notes, la recherche et la carte fonctionnent hors ligne, sans modèle ni compte externe.

## Premier essai

1. Choisis **Notes et recherche sans IA** et ouvre la démonstration du jardin partagé. Les six notes fictives restent séparées de ton coffre.
2. Crée une note ou importe un document. Relis les extraits avant de confirmer.
3. Explore les liens dans **Cartographie**. La recherche textuelle utilise SQLite, avec FTS5 si disponible.
4. Pour utiliser un modèle, choisis un service tel qu’Ollama ou LM Studio dans **Réglages**. Dans **Assistant IA**, vérifie les passages retenus avant génération.

## Données et confidentialité

Le coffre SQLite est conservé **en clair** dans `~/.cortex-community`. La mention « IA verrouillée » concerne les autorisations du moteur. Les exports peuvent contenir des notes privées. Consulte [SECURITY.md](SECURITY.md) avant d’importer des données sensibles.

Le serveur écoute sur 127.0.0.1. Ne l’expose pas à Internet. Le moteur que tu choisis peut avoir ses propres réglages réseau. Le partage mobile est réservé à l’application native.

## Développement

Les tests utilisent Python et Node.js. Le second contrôle ouvre un port temporaire sur la boucle locale avec un coffre fictif.

```sh
sh scripts/verify.sh
python3 -B scripts/check_http.py
```

Le mode navigateur est le point d’entrée de cette publication. Le code Swift figure dans `mac/`. Le script de compilation Mac dépend encore du paquet privé Community 2.2.2 pour Python, llama.cpp et l’icône. Cette compilation n’est donc pas reproductible depuis le seul dépôt. Aucun exécutable Mac n’est proposé ici. Voir [l’état des validations](VALIDATION.md).

## Participer

Les améliorations de l’accessibilité, de l’import et de la compatibilité Linux sont bienvenues. Consulte [CONTRIBUTING.md](CONTRIBUTING.md).

Copyright © 2026 log371. Code original sous [GNU Affero General Public License version 3 uniquement](LICENSE), sans garantie. Les [composants tiers](THIRD_PARTY.md) conservent leurs licences.
