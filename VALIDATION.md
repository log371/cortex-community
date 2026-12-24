# Session 3 · 2.2.3 · 24 décembre 2026

## Contrôles réalisés
- 28 tests automatisés. Les nouveaux cas portent sur la demande du mot de passe navigateur, la réponse autorisée, la liste des ressources et le filtrage des notes privées et archivées sur mobile.
- Le mode navigateur demande désormais des identifiants temporaires. Le démarrage natif conserve le canal privé de la 2.2.2.
- La compilation accepte le paquet Community 2.2.2 dont le SHA-256 est ba979ef013894245262258fc368a307afbadade10bc0107dec4109cfa062e089. Aucun besoin de l’archive personnelle initiale.
- 53 ressources applicatives listées dans scripts/assets.txt. Vérification des ressources vides et des marqueurs usuels de secrets. Aucun historique Git antérieur repris.
- Signature locale vérifiée. Le contrôle de distribution refuse ce paquet, faute de signature Developer ID Application.

## À valider avant diffusion
- Le cockpit 2.2.2 a été observé sur Mac. Refaire le parcours 2.2.3 sur un compte neuf, puis sur une copie de coffre fictif existant. Vérifier redémarrage, imports, sauvegarde et restauration.
- Le sandbox a refusé l’écoute TCP. Exécuter le contrôle HTTP réel et les jobs macOS/Linux sur GitHub. Les tests HTTP en mémoire ne valident pas les sockets.
- Tester le moteur local puis le partage mobile sur des appareils de test. Vérifier la fermeture des accès.
- Valider les droits de redistribution, compléter les notices.
- Signer le code imbriqué et le bundle avec Developer ID et Hardened Runtime, soumettre à Apple, agrafer le ticket et tester une copie téléchargée avec Gatekeeper.
- Cette revue ciblée ne certifie pas l’absence de vulnérabilités.
