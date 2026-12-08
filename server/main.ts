// `npm run multi`: starts the LAN multiplayer server (the app + WebSocket on one port).
// Options: --port 4173 (0 = any free port), --host 0.0.0.0 (127.0.0.1 = this PC only).
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { lanAddresses } from './addresses.ts';
import { loadQuizCategories, loadRaceItems } from './catalog.ts';
import { startMultiServer } from './multi-server.ts';

const HELP = `Serveur multijoueur VsStudioTypeRace (réseau local)

  npm run multi                 construit l'application puis lance le serveur
  npm run multi:serve -- [options]   lance le serveur sans reconstruire

Options :
  --port <n>    port d'écoute (défaut 4173 ; 0 = un port libre)
  --host <ip>   adresse d'écoute (défaut 0.0.0.0 = toutes les cartes réseau ;
                127.0.0.1 = ce PC seulement)
  --help        cette aide`;

function parseArgs(argv: string[]): { port: number; host: string } | null {
  let port = 4173;
  let host = '0.0.0.0';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') return null;
    if (a === '--port') {
      port = Number(argv[++i]);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Port invalide (0 à 65535).');
    } else if (a === '--host') {
      host = argv[++i] ?? '';
      if (!host) throw new Error('Adresse manquante après --host.');
    } else {
      throw new Error(`Option inconnue : ${a}`);
    }
  }
  return { port, host };
}

async function main(): Promise<void> {
  let args: { port: number; host: string } | null;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    console.error(HELP);
    process.exit(2);
  }
  if (!args) {
    console.log(HELP);
    return;
  }
  const root = join(import.meta.dirname, '..');
  const items = loadRaceItems(join(root, 'data'));
  const quiz = loadQuizCategories(join(root, 'data'));
  const time = () => new Date().toLocaleTimeString('fr-CH');
  let server;
  try {
    server = await startMultiServer({ port: args.port, host: args.host, distDir: join(root, 'dist'), items, quiz, log: (m) => console.log(`[${time()}] ${m}`) });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    console.error(code === 'EADDRINUSE' ? `Le port ${args.port} est déjà utilisé : essaie « npm run multi:serve -- --port 4180 ».` : `Démarrage impossible : ${String(err)}`);
    process.exit(1);
  }
  const lan = args.host === '0.0.0.0' ? lanAddresses(networkInterfaces()) : [];
  console.log('');
  console.log('Serveur multijoueur VsStudioTypeRace');
  console.log(`  ${items.length} textes de course (extraits et commandes)`);
  console.log(`  ${quiz.reduce((n, c) => n + c.questions.length, 0)} questions de quiz (${quiz.length} catégories)`);
  console.log(`  Sur ce PC :            http://localhost:${server.port}/#/multi`);
  if (args.host !== '0.0.0.0' && args.host !== '127.0.0.1') console.log(`  Adresse demandée :     http://${args.host}:${server.port}/#/multi`);
  for (const a of lan) console.log(`  Réseau local (${a.name}) : http://${a.address}:${server.port}/#/multi`);
  if (args.host === '0.0.0.0' && lan.length === 0) console.log('  Aucune adresse de réseau local privé trouvée (Wi-Fi ou câble branché ?).');
  console.log('');
  console.log('Les autres joueurs ouvrent une des adresses « Réseau local » dans Chrome ou Edge.');
  console.log('Pare-feu Windows : si Windows demande d\'autoriser Node.js, coche « Réseaux privés »');
  console.log('seulement, jamais « Réseaux publics ». Ce serveur est fait pour un réseau local de');
  console.log('confiance : ne l\'expose jamais sur Internet (pas de redirection de port sur la box).');
  console.log('Ctrl+C pour arrêter.');
  const stop = () => {
    console.log('\nArrêt du serveur.');
    void server.close().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

void main();
