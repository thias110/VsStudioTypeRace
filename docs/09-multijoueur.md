# Multijoueur : guide d'essai sur deux vrais PC

Depuis la fusion avec CodeDuel (Phase 9), un salon joue soit une course de frappe, soit un quiz. Le protocole est passé en version 2 : tous les PC doivent ouvrir l'application servie par le même serveur, une page restée en version 1 est refusée.

Ce guide sert à vérifier le mode multijoueur dans les conditions réelles : deux PC Windows (ou plus) sur le même réseau local. Les tests automatiques (`npm run check`) couvrent la logique et le serveur avec des clients simulés, et la page a été essayée avec trois navigateurs sur une même machine ; **rien n'a encore été essayé sur deux vrais PC, en Wi-Fi, avec le pare-feu Windows, un clavier suisse ou un lecteur d'écran**. C'est l'objet de cette liste.

## 1. Préparer le PC serveur

1. Ouvrir **PowerShell sous Windows** (pas WSL : sous WSL 2, le serveur est derrière une adresse virtuelle que les autres PC ne voient pas).
2. Dans le dossier du projet : `npm install`, puis `npm run multi`.
3. Noter les adresses affichées. Celle du Wi-Fi ou du câble ressemble à `http://192.168.x.y:4173/#/multi` (ou `10.x.y.z`, `172.16–31.x.y`). Les adresses de cartes virtuelles (Hyper-V, WSL, VirtualBox…) ne servent pas aux autres PC.
4. Si Windows affiche « Le pare-feu Windows a bloqué certaines fonctionnalités de Node.js » : cocher **Réseaux privés** seulement, décocher « Réseaux publics », puis « Autoriser ».

### Si les autres PC n'arrivent pas à se connecter

- Le réseau doit être « Privé » : Paramètres > Réseau et Internet > Wi-Fi (ou Ethernet) > le réseau > Type de profil réseau : **Privé**.
- Si la fenêtre du pare-feu n'est pas apparue, ouvrir le port dans PowerShell **en administrateur**, pour les réseaux privés seulement :

  ```powershell
  New-NetFirewallRule -DisplayName "VsStudioTypeRace multi" -Direction Inbound -Protocol TCP -LocalPort 4173 -Profile Private -Action Allow
  ```

  et la retirer après la séance :

  ```powershell
  Remove-NetFirewallRule -DisplayName "VsStudioTypeRace multi"
  ```

- Les Wi-Fi « invités », d'école ou d'hôtel isolent souvent les appareils entre eux : la page ne se charge pas du tout depuis l'autre PC. Essayer un câble, un autre réseau, ou le partage de connexion d'un téléphone.
- Port déjà pris : `npm run multi:serve -- --port 4180` (et ouvrir ce port dans le pare-feu si besoin).
- **Ne jamais** ouvrir ce port sur la box (redirection de port) ni lancer le serveur sur une machine exposée à Internet.

## 2. Liste d'essai (2 PC, puis 3 si possible)

Cocher au fur et à mesure ; noter le navigateur, la version de Windows et le type de réseau (Wi-Fi / câble).

| # | Action | Résultat attendu |
|---|---|---|
| 1 | Sur le PC 2, ouvrir l'adresse « Réseau local » dans Chrome ou Edge | La page Multijoueur s'ouvre, « Connecté au serveur 192.168.x.y:4173 » après le pseudo |
| 2 | PC 1 (le serveur peut aussi jouer, via `http://localhost:4173/#/multi`) crée un salon | Le salon apparaît sur le PC 2 en moins de 3 s |
| 3 | PC 2 rejoint, les deux cliquent « Je suis prêt » | « prêt » des deux côtés ; « Lancer la course » s'active chez le maître du salon |
| 4 | Lancer la course | Feux 3-2-1 puis « Partez ! » **en même temps** sur les deux écrans (écart visible < 0,2 s) ; aucune touche ne compte avant le vert |
| 5 | Taper en vrai, au clavier **suisse romand** | Accolades, crochets, barre oblique inverse et barre verticale (AltGr), accent circonflexe, accent grave et tilde (touches mortes) acceptés comme en mode Code ; la voiture de l'autre avance sans à-coups |
| 6 | Le premier arrive | Pastille « 1er », « Fin de la course dans 45 s » chez l'autre |
| 7 | Le second arrive | Écran de résultats identique sur les deux PC (ordre, temps, vitesse) |
| 8 | Statistiques sur chaque PC | Session présente avec « Inclure les courses multijoueur » coché, badge « course multi, 1er sur 2 », absente par défaut |
| 9 | Revanche, puis couper le Wi-Fi du PC 2 pendant 5 s en pleine course | « Connexion perdue, nouvelle tentative… », retour dans la même course |
| 10 | Couper le Wi-Fi du PC 2 plus de 15 s | Le PC 1 peut finir ; le PC 2 est « non classé » ou « parti » |
| 11 | Un 3e navigateur arrive pendant une course | « Tu regardes cette course : tu joueras la suivante » |
| 12 | Fermer l'onglet du maître du salon dans le salon | La main passe à l'autre joueur |
| 13 | Arrêter le serveur (Ctrl+C) | « Serveur multijoueur injoignable » avec l'aide, après environ 15 s de tentatives |

### Quiz en salon

| # | Action | Résultat attendu |
|---|---|---|
| Q1 | PC 1 crée un salon, choisit « Quiz », une catégorie, 5 questions, mode Classique | Le salon affiche « Quiz » et la catégorie sur le PC 2 |
| Q2 | Les deux sont prêts, le maître lance | « Début imminent », puis la même question en même temps sur les deux écrans, avec le même compte à rebours |
| Q3 | PC 2 répond vite, PC 1 attend | Chez PC 1, PC 2 est marqué « a répondu » ; la bonne réponse n'est montrée à personne avant la révélation |
| Q4 | PC 1 joue le 50/50 | Deux mauvaises réponses disparaissent chez PC 1 seulement ; le joker est grisé jusqu'à la fin de la partie |
| Q5 | Laisser passer le temps sans répondre | Révélation : bonne réponse marquée, « Temps écoulé » chez PC 1, points de chacun dans le tableau, puis question suivante |
| Q6 | Dernière question | Classement final identique sur les deux PC ; « Revanche » ramène au salon |
| Q7 | Fin de partie, puis page Quiz sur chaque PC | « Victoire ! Tu termines 1er sur 2. » (ou « 2e sur 2 ») ; les records solo de la page Quiz n'ont pas changé ; le résultat figure dans l'export JSON de la page Statistiques (champ `multi` du résultat de quiz) |
| Q8 | Refaire en Mort subite, PC 2 se trompe exprès | PC 2 est éliminé et regarde la suite ; PC 1, encore en jeu, est classé devant |
| Q9 | Couper le Wi-Fi du PC 2 5 s pendant une question | Retour dans la même partie, sur la question en cours |

## 3. Accessibilité à vérifier à la main

- **Clavier seul** : Tab jusqu'au pseudo, aux salons, « Je suis prêt », « Lancer la course » ; au départ, la zone de frappe a le focus ; Maj+Tab en sort.
- **Lecteur d'écran** (NVDA ou Narrateur) : « Départ dans 3 secondes », « Partez ! », puis seulement les arrivées, les abandons, les 45 dernières secondes et le meneur (au plus toutes les 10 s) ; pas une annonce par touche.
- **Animations réduites** (Windows : Paramètres > Accessibilité > Effets visuels > Effets d'animation désactivés) : pas de lissage des voitures, pas d'animation des feux ni des pastilles.
- **Petit écran** (téléphone sur le même Wi-Fi, ou fenêtre étroite) : pas de défilement horizontal, une voie par ligne.

## 4. Ce que le serveur fait et ne fait pas

- Il garde les salons en mémoire ; **rien n'est écrit sur le disque**. Chaque joueur enregistre sa propre course dans son navigateur.
- Il vérifie la vraisemblance (350 mots/min au plus, durée annoncée à ±1,5 s de la sienne, pas de progression avant le départ) mais **n'est pas un anti-triche** : entre amis sur un réseau de confiance seulement.
- Reprise après coupure : 15 s, tant que l'onglet reste ouvert (recharger la page crée un nouveau joueur).
- En quiz, il tire les questions dans `data/quiz/`, garde les bonnes réponses, mesure lui-même le temps de réponse, calcule les jokers 50/50 et Indice et compte les points. Il annonce au démarrage le nombre de questions chargées (« 688 questions de quiz (29 catégories) »).
